'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  CalendarClockIcon,
  CheckIcon,
  ChevronDownIcon,
  LoaderCircleIcon,
  ExternalLinkIcon,
  PenLineIcon,
  SendIcon,
  Share2Icon,
  SmartphoneIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Badge } from '@/components/reui/badge'
import { IconTile } from '@/components/reui/icon-tile'
import { Alert, AlertDescription, AlertTitle } from '@/components/reui/alert'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Field, FieldContent, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Spinner } from '@/components/ui/spinner'
import {
  Stepper,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperNav,
  StepperSeparator,
  StepperTitle,
  StepperTrigger,
} from '@/components/reui/stepper'
import { PLATFORM_CHIP_ORDER } from '@/lib/auto-schedule'
import {
  deviceSlotStatusBadge,
  isDeviceSlotLive,
  type AccountDeviceSlotSummary,
} from '@/lib/device-slot-types'
import type {
  PublishedUploadView,
  SaveOutcome,
  SourceUpload,
  TikTokCartReadinessStatus,
} from './auto-schedule-types'
import { cn } from '@/lib/utils'
import { logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'
import { cartCountIsComplete } from '@/lib/cart-status'
import { CommentComposer } from './comment-composer'
import { ContentAccountPicker } from './content-account-picker'
import { blocksEqual } from '@/lib/comment-blocks'
import type { CommentBlock } from '@/db/schema'
import { formatWibStamp } from '@/lib/wib-time'
import { EASE_OUT } from '@/components/motion-provider'
import { composeCommentBlocks, seedCommentBlocks, type PublicationView } from '@/lib/publication-draft'
import { classifyAffiliateLink } from '@/lib/products'
// A VALUE import, not a type one: `stagesForPlatform` is the single source of
// truth for how many steps a platform owes, and a second copy here would drift.
// Safe in a client component — `publication-draft` above already pulls the same
// drizzle-backed modules in.
import {
  blockedStepSubtitle,
  DRAFT_FIELD_MESSAGE,
  doneStepSubtitle,
  draftFieldProblem,
  overallLabel,
  stageBlockedReason,
  stagesForPlatform,
  stepState,
  type StageKind,
  type StageRecord,
  type StageStatus,
} from '@/lib/publication-stages'

/**
 * The publication panel, in two exports that the panel places separately:
 * `AutoScheduleDraftFields` is the shared caption and comment, and
 * `AutoSchedulePlatformRows` is one accordion row per platform in the fixed
 * order. Both now sit in the column beside the media, the drafts above the rows
 * (moved 2026-09-16, ADR-0025) — they are separate exports because the draft
 * state and its save stay in ONE component, so the caption can never outlive the
 * comment it is saved with.
 *
 * The Stepper's `value` is DERIVED from the first unfinished stage. Letting a
 * click drive it would render every earlier step as completed — including steps
 * the engine never accepted — because the primitive computes "completed" from
 * the active index.
 */

export interface PublicationRowView {
  id: string
  platform: string
  accountId: string
  accountUsername?: string | null
  /**
   * The Akun is archived — retired, not gone.
   *
   * The name is still shown; what this changes is that nothing may be posted
   * through it, so the Post button is disabled. Distinct from a row with no
   * account at all, which has no Post button to disable.
   */
  accountArchived?: boolean
  stages: StageRecord[]
  overall: { label: string; tone: 'idle' | 'working' | 'partial' | 'done' | 'failed' | 'unknown' }
  auto: {
    ready: boolean
    supportedStages: 'none' | 'main' | 'main_and_comment'
    /**
     * Why the automatic dispatch stands where it does. Also the source the
     * engine-link badge reads — it separates "never linked" from "linked but
     * never checked", which the raw `connectionStatus` column cannot.
     */
    reasonCode: string
    reason: string
  }
  deviceSlot?: AccountDeviceSlotSummary | null
}


/**
 * The badge vocabulary, COLLAPSED to four states by request.
 *
 * `overallLabel` computes nine distinct labels server-side; the badge only has
 * to answer "does this need looking at?" — the stepper inside the body carries
 * the detail. The two review states (unknown/legacy) fold into `In progress`
 * because they are rare, their per-step detail still renders inside, and a
 * fifth badge for them would exist for almost nobody.
 */
/* Variants straight from the four registry examples, agreed 2026-09-16:
    c-badge-17 (warning-light) Waiting · c-badge-16 (info-light) In progress ·
    c-badge-14 (destructive-light) Failed · c-badge-15 (success-light) Completed.
    No icon inside the badge by request — text only. */
const BADGE_STATES = {
  waiting:    { label: 'Waiting',     variant: 'warning-light' } as const,
  inprogress: { label: 'In progress', variant: 'info-light' } as const,
  failed:     { label: 'Failed',      variant: 'destructive-light' } as const,
  completed:  { label: 'Completed',   variant: 'success-light' } as const,
}

/** Which collapsed state each server tone maps to. */
const TONE_TO_BADGE: Record<string, keyof typeof BADGE_STATES> = {
  idle: 'waiting',
  working: 'inprogress',
  partial: 'inprogress',
  unknown: 'inprogress',
  legacy: 'inprogress',
  failed: 'failed',
  done: 'completed',
}

/** Resolve one row's badge state — the single place tone becomes words. */
function badgeFor(tone: string) {
  return BADGE_STATES[TONE_TO_BADGE[tone] ?? 'inprogress']
}

/**
 * The engine-link badge, in English by request, in two states.
 *
 * The domain genuinely has a third — an account linked but never checked
 * (CONTEXT.md, Status Koneksi Automate Tools) — and this drops it by request. The
 * direction it collapses in matters: the badge claims what the engine will
 * accept, and a link nobody verified is not evidence it will. So only the codes
 * that mean "ready to post" read green; every other reason reads "Not
 * connected", including the never-checked one.
 *
 * Keyed on the server's `reasonCode` rather than the raw `connectionStatus`
 * column, because that column defaults to 'unknown' on EVERY account — including
 * ones with no integration at all — so it cannot tell a real link from a blank
 * field. `reasonCode` is the gate the server already computed for this question.
 *
 * `c-badge-15` supplies the green half and `c-badge-14` the red.
 */
const CONNECTED_CODES = new Set(['ready', 'comment_unsupported'])

function connectionBadge(reasonCode: string): {
  label: string
  variant: 'success-light' | 'warning-light' | 'destructive-light'
} {
  // The source platform is not a TARGET — the engine never posts there, so
  // "Not connected" would describe a link that was never supposed to exist.
  // Naming the actual reason beats implying a connection is missing (2026-09-25).
  if (reasonCode === SOURCE_UNSUPPORTED) {
    return { label: 'Not supported', variant: 'destructive-light' }
  }
  if (reasonCode === 'device_offline') {
    return { label: 'HP Offline', variant: 'warning-light' }
  }
  if (reasonCode === 'device_logged_out') {
    return { label: 'Sesi Logout', variant: 'destructive-light' }
  }
  if (reasonCode === 'device_app_missing') {
    return { label: 'App Kosong', variant: 'destructive-light' }
  }
  if (reasonCode === 'device_account_mismatch') {
    return { label: 'Salah Akun', variant: 'warning-light' }
  }
  return CONNECTED_CODES.has(reasonCode)
    ? { label: 'Connected', variant: 'success-light' }
    : { label: 'Not connected', variant: 'destructive-light' }
}

/**
 * What the save control is showing.
 *
 * `saved` is a claim about the SERVER, so it is never assumed — it is set only
 * from the result of a request that came back clean.
 */
type SaveStatus = 'idle' | 'saving' | 'saved'

/**
 * The dark-mode treatment, kept as two complete literal class strings.
 *
 * Tailwind finds classes by scanning source text, so `dark:invert` has to appear
 * whole — building it from a conditional at runtime leaves it invisible to the
 * scanner and the rule never reaches the built CSS. `'dark:invert'` is the
 * near-black monochrome marks (TikTok, Threads), which otherwise disappear on
 * the dark theme.
 */
const LOGO_DARK_CLASS = {
  invert: 'dark:invert',
  plain: '',
} as const

const STAGE_TITLES: Record<StageKind, string> = {
  main: 'Posting',
  comment: 'Comment',
  cart: 'Keranjang produk',
}

/**
 * How far apart two stages sit — one value, no conditions.
 *
 * There are three stepper branches in this panel (a queue row; a platform with
 * an Unggahan but no row; a platform with neither) and all three render the
 * SAME two stages for Threads and Facebook. The gap between them therefore has to
 * be the same too, or the distance becomes a signal that means something it
 * does not: a platform that had already been posted sat visibly closer to its
 * neighbour than one that had not (reported 2026-09-27).
 *
 * It was conditional before, and branched on `isLast` — which is a real
 * distinction for the CONNECTOR, not for the spacing. So the spacing is now a
 * constant here and the only thing a stage decides for itself is whether it
 * carries a connector.
 *
 * `pb-6`, not ReUI's `pb-12`: this panel's own queue rows have used 24px since
 * they were built, and matching them is what "one distance everywhere" means
 * here. The registry dialog keeps its own.
 */
const STAGE_GAP = 'pb-6'

/**
 * What a completed step shows under its title: the date and time, nothing else.
 *
 * Both the "WIB" suffix and the "Dicatat manual / Otomatis" prefix were dropped
 * by request. The zone was repetition — every time in this dashboard is already
 * WIB (lib/wib-time.ts) — while the method is still recorded on the stage; it is
 * simply not surfaced here any more. This is a label change only: the instant is
 * still rendered in Jakarta time, so the hour never shifted.
 *
 * The completed branch used to branch on `timePrecision` and print the day alone
 * for a date-precision record, which is what made this column read as mixed —
 * the row-less rows beside it went through `doneStepSubtitle`, and the two could
 * not agree (reported 2026-09-27). Both now render `formatWibStamp`, so there is
 * one line shape for one answer.
 */
function stageSubtitle(stage: StageRecord | undefined): ReactNode {
  if (!stage) return 'Belum ada data'
  if (stage.status === 'completed') {
    return formatWibStamp(stage.resultAt)
  }
  if (stage.status === 'failed') {
    if (stage.failureCode === 'missed_schedule_window') {
      return (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <Badge variant="warning-light" size="sm">Terlewat</Badge>
          <span>{stage.failureMessage?.trim() || 'Jadwal terlewat — jadwalkan ulang ke blok kosong'}</span>
        </span>
      )
    }
    if (stage.providerId === 'mobile-mcp') {
      return stage.failureMessage?.trim()
        ? `${stage.failureMessage.trim()} · Coba lagi`
        : 'Gagal auto, coba lagi'
    }
    // A failed AUTOMATIC dispatch is retryable from the same menu, so it says
    // so. A failed MANUAL recording is not a retry — the operator has to fix
    // what they typed — and telling them to "try again" would be wrong.
    return stage.method === 'auto'
      ? 'Gagal auto, coba lagi'
      : (stage.failureMessage ?? 'Gagal')
  }
  if (stage.status === 'unknown') {
    if (stage.providerId === 'mobile-mcp') {
      return stage.failureMessage?.trim() || 'Perlu diperiksa di HP sebelum kirim ulang'
    }
    return 'Perlu diperiksa'
  }
  if (stage.status === 'progress' && stage.scheduledAt) {
    return `Terjadwal · ${formatWibStamp(stage.scheduledAt)} WIB`
  }
  // In flight. Only the submission itself is uploading; a scheduled post waits at the provider.
  if (stage.status === 'submitting' || stage.status === 'progress') {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Spinner className="size-3" />
        Uploading
      </span>
    )
  }
  if (stage.status === 'not_applicable') return 'Tidak berlaku'
  return 'Menunggu'
}

/**
 * The order steps are read in, and the kinds a row can show.
 *
 * `cart` is deliberately absent even though `StageKind` still carries it: rows
 * written before Shopee became a single-step target still have a cart stage in
 * the database, and it must not reappear as a step nobody can take. The type
 * keeps it so those legacy rows can still be READ; this list keeps it off the
 * screen.
 */
// Applicable steps come from stagesForPlatform, including legacy rows.

/**
 * Whether the engine can dispatch this stage on its own, TODAY.
 *
 * Only the main post. The Auto ITEM still renders on every step (by request,
 * 2026-09-23) so the comment step shows what will exist — but it arrives
 * disabled with the "Not connected" badge, because the call cannot be made:
 * the provider's comment endpoint (`POST /posts/{id}/comments`, verified in
 * its OpenAPI spec 2026-09-23) lives on the session-auth surface, and our
 * API key is only honoured on `/public/v1/*` (probed: 401 on every header
 * variant). Activating it is a separate PR that trades the API key for login
 * credentials — until then, promising a working Auto here would be a lie.
 */
function autoSupportsStage(
  kind: StageKind,
  supportedStages: PublicationRowView['auto']['supportedStages'] = 'main',
): boolean {
  if (kind === 'main') return true
  if (kind === 'comment') return supportedStages === 'main_and_comment'
  return false
}

/**
 * The reasonCode the comment step's Auto badge carries while the engine has
 * no path to that endpoint.
 *
 * Deliberately NOT `comment_unsupported` — that is the ROW-level code of a
 * healthy connection (it sits in `CONNECTED_CODES` and would read green).
 * Any code outside that set reads "Not connected", which is the honest state
 * of the comment dispatch.
 */
const COMMENT_AUTO_PENDING = 'comment_engine_pending'

/**
 * The reasonCode the TikTok source row's Auto badge carries (2026-09-25).
 *
 * A different reason from `COMMENT_AUTO_PENDING` and from every row-level code:
 * the engine cannot post to TikTok at all, so no account integration would ever
 * make this one connect. `connectionBadge` names it "Not supported" rather than
 * the default "Not connected", which would send the operator to check an
 * integration link that is not the problem.
 */
const SOURCE_UNSUPPORTED = 'source_platform_unsupported'

/**
 * The caption and comment for one Content, saved by an explicit button.
 *
 * `onSaveDraft` is deliberately NOT part of `rows`/`busy`/`onAutoPost` — this
 * half never dispatches anything, so it is given only what it needs to edit and
 * save the shared draft.
 */
export function AutoScheduleDraftFields({
  contentId,
  publication,
  canEdit,
  accountUsername,
  accountSaving,
  deviceSlot,
  onAccountChange,
  onAccountSave,
  onSaveDraft,
}: {
  contentId: string
  publication: PublicationView | null
  canEdit: boolean
  /** The handle this Content posts as, on every platform (2026-09-26). */
  accountUsername: string | null
  /** True while the chosen handle is being written. */
  accountSaving: boolean
  /** Physical mobile device slot bound to the chosen Akun identity, when any. */
  deviceSlot?: AccountDeviceSlotSummary | null
  /** The pick as typed, not yet committed. */
  onAccountChange: (username: string | null) => void
  /** Commit the pick — this is what persists it and what locks the field. */
  onAccountSave: () => void
  /**
   * What the save attempt did. `saved` is the only value that lets the control
   * claim "Tersimpan"; `conflict` means someone else saved first and the editor
   * must ask before overwriting.
   */
  onSaveDraft: (input: {
    caption: string
    commentText: string
    commentBlocks: CommentBlock[]
    expectedRevision: number
  }) => Promise<SaveOutcome>
}) {
  const [clockNow, setClockNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  const deviceStatus = deviceSlot ? deviceSlotStatusBadge(deviceSlot, clockNow) : null
  const [caption, setCaption] = useState(publication?.caption ?? '')
  const [blocks, setBlocks] = useState<CommentBlock[]>(
    seedCommentBlocks(publication?.commentBlocks, publication?.commentText),
  )
  /* Memoized so the composed text below keeps a STABLE input. `?? []` builds a
     fresh array on every render otherwise, which would make every `useMemo`
     that reads it recompute on every keystroke anywhere in the editor — the
     exact thing a memo is for. The identity genuinely only changes when the
     server sends a new `links`, which is a new `publication` object anyway. */
  const links = useMemo(() => publication?.links ?? [], [publication])
  /**
   * The comment as plain words, DERIVED from the blocks the composer holds.
   *
   * It used to be a `useState` of its own, seeded from the server once and then
   * only ever read — the Komentar field writes `blocks`, and nothing has ever
   * called `setCommentText`. So it never moved after the first render, and
   * every save sent `commentText: ''`. A second save therefore overwrote the
   * column with an empty string, which is what the operator saw as "the first
   * save works, the second one does not" (reported 2026-09-27).
   *
   * Deriving it removes the second source of truth rather than resyncing it. The
   * text lives in the blocks; `composeCommentBlocks` turns those into the
   * string the column stores, and it is the same function the server calls.
   */
  const commentText = useMemo(
    () => composeCommentBlocks(blocks, links, publication?.commentText ?? ''),
    [blocks, links, publication?.commentText],
  )
  const catalogWarningProducts = useMemo(
    () =>
      links
        .filter((link) => !link.missing && classifyAffiliateLink('shopee', link.affiliateUrl) === 'catalog_warning')
        .map((link) => link.productName),
    [links],
  )
  const missingAffiliateProducts = useMemo(
    () => links.filter((link) => link.missing).map((link) => link.productName),
    [links],
  )
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  // Which field the caret is in, so the save control can appear beside the one
  // being worked on. `null` means neither.
  const [focusedField, setFocusedField] = useState<'caption' | 'comment' | null>(null)
  const [status, setStatus] = useState<SaveStatus>('idle')
  // Set when the server refused the save because someone else saved first. It
  // STAYS set until the operator answers it, because the next click on Simpan
  // would overwrite that other person's text — a decision that must not be made
  // by a toast that has already scrolled away.
  const [conflict, setConflict] = useState(false)
  // Whether a save was refused for a bad field, so the messages can speak up
  // even before the operator leaves the field they emptied (2026-09-27).
  const [attempted, setAttempted] = useState(false)

  const revision = publication?.revision ?? 1

  /**
   * What each field is refusing right now, against the server's copy.
   *
   * `hadText` is the LAST state the operator acknowledged, not the field's own
   * current value — that is what tells "never written" apart from "just
   * emptied", which is the whole rule. See `draftFieldProblem`.
   */
  const captionProblem = draftFieldProblem(caption, publication?.caption ?? '')
  const commentProblem = draftFieldProblem(commentText, publication?.commentText ?? '')
  const hasFieldProblem = captionProblem !== null || commentProblem !== null

  // Unlocking is admin-only in the API too; this only decides whether to offer it.

  // The editor's own values, readable from inside `save` AFTER the request comes
  // back. A closure cannot answer this: `caption` and `blocks` there are the
  // values captured when the button was pressed, not what the operator sees now.
  // Written in an effect, not during render — assigning a ref while rendering
  // breaks under concurrent rendering and offscreen pre-rendering.
  const editorRef = useRef({ caption, commentText, blocks })
  useEffect(() => {
    editorRef.current = { caption, commentText, blocks }
  }, [caption, commentText, blocks])

  // Same reason: the reset effect below must tell "the operator has unsaved
  // edits" apart from "the server sent a fresh copy of the same draft".
  const dirtyRef = useRef(false)
  useEffect(() => {
    dirtyRef.current = dirty
  }, [dirty])

  // Which Content the editor currently holds, so the reset effect can tell a
  // switch (always reset) from a refresh of the same one (may not).
  const contentIdRef = useRef(contentId)

  /**
   * Save the draft — the ONLY path that writes.
   *
   * This used to be an autosave: a timer fired 800ms after the last keystroke.
   * It was replaced by this explicit button at the operator's request, because
   * an automatic write gave no moment at which "did that go through?" could be
   * answered — the only feedback was a line of text while the request was in
   * flight, and nothing at all once it succeeded.
   *
   * `dirty` is cleared only on a save that came back clean, so a failure leaves
   * the draft marked unsaved rather than silently pretending otherwise.
   */
  const save = async () => {
    if (!dirty || !canEdit) return
    // Nothing is sent while a field is refusing: the button is deliberately NOT
    // disabled for this (repo rule — a dead button with no explanation sends
    // people hunting), so the click lands here and the field speaks up instead.
    // The draft stays exactly as typed either way, so the operator can fix one
    // word and press Simpan again.
    if (hasFieldProblem) {
      setAttempted(true)
      setStatus('idle')
      return
    }
    setAttempted(false)
    setStatus('saving')
    setSaving(true)
    const sent = { caption, commentText, blocks }
    const outcome = await onSaveDraft({
      caption,
      commentText,
      commentBlocks: blocks,
      expectedRevision: revision,
    })
    setSaving(false)
    if (outcome === 'conflict') {
      // The draft stays exactly as typed — that is the whole point of this
      // branch. The standing notice takes over from here.
      setConflict(true)
      setStatus('idle')
      return
    }
    if (outcome === 'failed') {
      // Back to idle, not to `saved`: the server never confirmed this draft, and
      // the button must not claim it did.
      setStatus('idle')
      return
    }
    // A clean save clears any earlier notice: this revision is the server's now.
    setConflict(false)
    // Typed-while-saving: the request landed, but the editor now holds MORE than
    // it carried. Marking it clean would claim the newer text was saved too, and
    // the next refresh would then sync it away — the exact loss this guard
    // exists to prevent. Compared by VALUE, not by reference: the server's echo
    // of this very save arrives as freshly parsed arrays, so `===` would report
    // a difference where there is none. Erring toward "still dirty" only ever
    // costs a second click.
    const stillAsSent =
      editorRef.current.caption === sent.caption &&
      editorRef.current.commentText === sent.commentText &&
      blocksEqual(editorRef.current.blocks, sent.blocks)
    if (!stillAsSent) {
      setStatus('idle')
      return
    }
    setDirty(false)
    setStatus('saved')
  }

  /**
   * Take the server's version, discarding what is in the editor.
   *
   * Only reachable from the conflict notice, and only as a deliberate choice:
   * this is the one action here that throws away typed text. `dirty` is dropped
   * first so the reset effect below is allowed to adopt the fetched copy.
   */
  const discardLocalDraft = () => {
    setConflict(false)
    setDirty(false)
    setStatus('idle')
    setCaption(publication?.caption ?? '')
    // `commentText` is derived from the blocks, so re-seeding the blocks from
    // the server is the whole of it — there is no second value to put back.
    setBlocks(seedCommentBlocks(publication?.commentBlocks, publication?.commentText))
  }

  // "Tersimpan" is a claim about the server, so it is dropped as soon as the
  // draft stops matching what was saved. Derived at render rather than synced
  // through an effect — there is no state to keep in step, only a value to
  // compute, and an effect here would cascade a second render for nothing.
  const shownStatus: SaveStatus = dirty && status === 'saved' ? 'idle' : status

  /**
   * Move the save control to the field the caret just entered.
   *
   * The pill is shown beside whichever field holds the caret, but `status` is
   * ONE value for the shared draft — so saving the comment and then clicking
   * into Caption showed Caption's pill already green "Tersimpan", a claim about
   * a field nobody had touched. Arriving at a DIFFERENT field drops the claim,
   * and the pill reads "Simpan" until that field is saved itself.
   *
   * Reset on ARRIVAL rather than on blur: clicking the pill blurs its own field
   * first, and dropping the state then would hide the control before the click
   * could land.
   */
  const focusField = (next: 'caption' | 'comment') => {
    if (next !== focusedField && status === 'saved') setStatus('idle')
    setFocusedField(next)
  }

  // Reset when another Content is chosen: without this the editor would keep
  // showing the previous Content's copy as if it were this one's.
  //
  // Three cases have to be told apart, and only the first two may overwrite what
  // the operator sees:
  //
  //  1. SWITCH — a different Content. Always adopt, whatever the editor holds.
  //  2. ECHO — the server returning the row this very save just wrote. The
  //     values already match the editor, so there is nothing to adopt; treating
  //     it as external would clear the "Tersimpan" the save just earned.
  //  3. REFRESH with unsaved edits — `Periksa Status`, auto-post or unlock all
  //     hand down a NEW object (and a new `commentBlocks` array, since jsonb is
  //     parsed fresh). Adopting here is what used to wipe typed-but-unsaved
  //     copy, so the local draft wins until it is saved.
  //
  // Read through refs rather than as deps: this must observe the LATEST editor
  // state without re-running every time a keystroke changes it. Both refs are
  // written by effects declared ABOVE this one, so they are already current for
  // this commit.
  useEffect(() => {
    const switched = contentIdRef.current !== contentId
    contentIdRef.current = contentId

    // This component is not remounted when another Content is chosen (it is the
    // same element with a different prop), so a notice about ONE Content's
    // conflict must not follow the operator to the next one. The same goes for
    // a field's complaint: it is about what THIS Content's fields hold.
    if (switched) {
      setConflict(false)
      setAttempted(false)
    }

    const nextCaption = publication?.caption ?? ''
    const nextText = publication?.commentText ?? ''
    const nextBlocks = seedCommentBlocks(publication?.commentBlocks, publication?.commentText)
    const editor = editorRef.current

    if (
      !switched &&
      editor.caption === nextCaption &&
      editor.commentText === nextText &&
      blocksEqual(editor.blocks, nextBlocks)
    ) {
      return
    }
    if (!switched && dirtyRef.current) return

    setCaption(nextCaption)
    // `nextText` is no longer adopted into state — `commentText` is derived from
    // the blocks (see above), so re-seeding the blocks carries the server's
    // words with it. Keeping a separate value to write back here is what let the
    // two drift apart.
    setBlocks(nextBlocks)
    setDirty(false)
    setStatus('idle')
  }, [contentId, publication?.caption, publication?.commentText, publication?.commentBlocks])

  return (
    <div className="settings-form flex flex-col gap-4">
      {/* The conflict notice. It sits ABOVE the fields and does not go away on
          its own: the next Simpan would overwrite whoever saved first, and that
          decision has to be visible while it is being made. `Alert` (ReUI,
          variant `warning`) rather than a bare paragraph so it reads as a state
          of the form, not as helper text for a field. */}
      {conflict && canEdit && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          {/* Short on purpose: the primitive's `AlertTitle` is `line-clamp-1`,
              and this alert sits in the editor column, which is often ~174px
              wide beside the fixed 340px media column. A longer sentence would
              be cut off with an ellipsis — the detail belongs in the
              description, which wraps. */}
          <AlertTitle>Materi sudah diubah</AlertTitle>
          {/* The buttons sit INSIDE the description, not in `AlertAction`.
              `AlertAction` places them in a third grid column (`sm:col-start-3`,
              plus a `row-end-3` the parent sets) — correct for a wide alert, but
              this editor column is often ~220px wide (fixed 340px media column
              beside a resizable pane), where that leaves the sentence about one
              character per line. The parent's rule outranks any class passed
              here, so the placement cannot be overridden from this side; the
              description slot is what stacks them under the text. */}
          <AlertDescription>
            Tulisanmu belum tersimpan dan masih utuh di bawah. Menyimpan sekarang akan
            menimpa versi terbaru.
            <div className="mt-1 flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="xs" onClick={discardLocalDraft}>
                Lihat versi terbaru
              </Button>
              <Button type="button" size="xs" onClick={() => void save()} disabled={saving}>
                Simpan &amp; timpa
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      <FieldGroup>
        {/* The identity of the Content, ABOVE the copy (2026-09-26). It sits
            first because it decides what the platform rows below can say: with
            no name chosen they all read "Pilih akun dulu", and every one of
            them lights up the moment this is set. Placing it under the caption
            would put the cause below the effect. */}
        <ContentAccountPicker
          value={accountUsername}
          onChange={onAccountChange}
          onSave={onAccountSave}
          saving={accountSaving}
          disabled={!canEdit}
        />
        {accountUsername && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <SmartphoneIcon className="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
              {deviceSlot ? (
                <span className="truncate font-medium">
                  {deviceSlot.deviceName}
                  <span className="text-muted-foreground font-normal"> · {deviceSlot.bridgeName}</span>
                </span>
              ) : (
                <span className="text-muted-foreground">
                  Pasang di Account → Devices untuk jadwal mobile
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {deviceSlot && deviceStatus ? (
                <>
                  <Badge variant="outline" size="sm">Slot {deviceSlot.slotNumber}/2</Badge>
                  <Badge variant={deviceStatus.variant} size="sm">{deviceStatus.label}</Badge>
                </>
              ) : (
                <Badge variant="secondary" size="sm">Belum terpasang ke HP</Badge>
              )}
            </div>
          </div>
        )}
        <Field data-invalid={attempted && captionProblem ? true : undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor="pub-caption">Caption</FieldLabel>
            {canEdit && publication?.templateCaption?.trim() && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={saving}
                onClick={() => {
                  setCaption(publication.templateCaption ?? '')
                  setDirty(true)
                  focusField('caption')
                }}
              >
                Isi dari Template
              </Button>
            )}
          </div>
          {/* `relative` anchors the save pill to THIS field. The pill is an
              overlay, so it needs a slot to cover that is ALREADY there — the
              spacer below, not empty air. Sizing the container instead would let
              the pill sit on top of the textarea's last line, since the content
              is exactly as tall as the box. */}
          <FieldContent className="relative">
            <Textarea
              id="pub-caption"
              value={caption}
              disabled={!canEdit}
              aria-label="Caption bersama"
              aria-invalid={attempted && captionProblem ? true : undefined}
              onChange={(e) => {
                setCaption(e.target.value)
                setDirty(true)
              }}
              onFocus={() => focusField('caption')}
              // Not cleared on blur: the control must survive the click on the
              // button below, which blurs this field first. It is hidden when
              // the OTHER field takes the caret, which reads the same.
              className="min-h-20 text-sm"
            />
            {/* Only after a refused save, never on the way in — a Content may be
                opened before anything is written, and that is not a problem to
                announce before the operator has typed a word. */}
            {attempted && captionProblem && <FieldError>{DRAFT_FIELD_MESSAGE[captionProblem]}</FieldError>}
            {/* Reserved slot, always present. This is what keeps Komentar from
                jumping when the pill appears — and, since it is reserved whether
                or not the pill shows, it is also what seats Komentar lower than
                it sat before. Height = the pill's own: h-7 from Button
                size="sm" plus the overlay's pt-2. */}
            <div className="h-9 shrink-0" aria-hidden="true" />
            {canEdit && (
              <SaveControl
                expanded={focusedField === 'caption'}
                status={shownStatus}
                saving={saving}
                onSave={save}
              />
            )}
          </FieldContent>
        </Field>

        <Field data-invalid={attempted && commentProblem ? true : undefined}>
          <FieldLabel>Komentar / Balasan Threads</FieldLabel>
          <FieldContent className="relative">
            <CommentComposer
              blocks={blocks}
              links={links}
              disabled={!canEdit}
              onChange={(next) => {
                setBlocks(next)
                setDirty(true)
              }}
              onFocus={() => focusField('comment')}
            />
            {/* Same rule and same timing as the caption's — see there. The
                check runs against the COMPOSED text (words plus the product
                lines), because that is what the column stores and what would
                actually be published. */}
            {attempted && commentProblem && <FieldError>{DRAFT_FIELD_MESSAGE[commentProblem]}</FieldError>}
            {/* Same reserved slot as Caption — see the note there. */}
            <div className="h-9 shrink-0" aria-hidden="true" />
            {canEdit && (
              <SaveControl
                expanded={focusedField === 'comment'}
                status={shownStatus}
                saving={saving}
                onSave={save}
              />
            )}
          </FieldContent>
        </Field>

      </FieldGroup>

      {(catalogWarningProducts.length > 0 || missingAffiliateProducts.length > 0) && (
        <Alert variant="warning">
          <TriangleAlertIcon className="size-4" aria-hidden="true" />
          <AlertTitle>Periksa link affiliate produk sebelum auto-post</AlertTitle>
          <AlertDescription className="flex flex-col gap-1 text-xs">
            {missingAffiliateProducts.length > 0 && (
              <span>
                Belum ada link affiliate Shopee: <strong>{missingAffiliateProducts.join(', ')}</strong>.
              </span>
            )}
            {catalogWarningProducts.length > 0 && (
              <span>
                Masih memakai link katalog biasa (bukan <code className="font-mono">s.shopee.co.id</code>):{' '}
                <strong>{catalogWarningProducts.join(', ')}</strong> — ganti di Brand Product agar komisi tercatat.
              </span>
            )}
          </AlertDescription>
        </Alert>
      )}

    </div>
  )
}

/**
 * The save control, built on the ReUI example `c-button-44` (async action button
 * with loading and success states) and adapted, not restyled:
 *
 * - Its `setTimeout(() => setStatus("success"), 900)` demo is replaced by the
 *   real request. Claiming "saved" from a timer would be a lie about the server.
 * - It sits in a panel where BOTH fields share ONE draft, so the control is
 *   rendered per field while the state behind it is shared.
 *
 * It fills a slot its parent has ALREADY reserved, so showing and hiding it
 * moves nothing else on screen. The height animation is still worth having: the
 * pill swells and fades into that slot instead of snapping into it.
 *
 * `absolute` is load-bearing. In flow, this growing subtree would add its height
 * to the FieldContent and shove Komentar downward the moment the caret arrived —
 * the operator would reach for the next field and find it moved. The wrapper
 * below carries `relative`, so the overlay covers only its own field.
 *
 * `AnimatePresence` must outlive the pill, with the conditional INSIDE it:
 * unmounting the AnimatePresence along with the pill is what stops the collapse
 * from ever playing.
 */
function SaveControl({
  expanded,
  status,
  saving,
  onSave,
}: {
  /** This control's field holds the caret, so the pill is shown. */
  expanded: boolean
  status: SaveStatus
  saving: boolean
  onSave: () => Promise<void>
}) {
  // `AnimatePresence` must outlive the pill, and the conditional has to live
  // INSIDE it — unmounting the AnimatePresence along with the pill is what stops
  // the collapse from ever playing. `initial={false}` then only suppresses the
  // animation on this component's own first paint, which has nothing to show.
  return (
    <AnimatePresence initial={false}>
      {expanded && (
        <motion.div
          key="save-control"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.2, ease: EASE_OUT }}
          className="absolute inset-x-0 bottom-0 flex justify-end overflow-hidden"
        >
          <Button
            type="button"
            size="sm"
            // A click while a save is in flight would post the same draft twice.
            // Clicking with nothing to save is harmless — the handler no-ops.
            disabled={saving}
            aria-busy={saving}
            aria-live="polite"
            onClick={() => void onSave()}
            className={cn('min-w-32', status === 'saved' && 'bg-success text-success-foreground')}
          >
            {saving ? (
              <>
                <Spinner aria-hidden="true" />
                Menyimpan...
              </>
            ) : status === 'saved' ? (
              <>
                <CheckIcon aria-hidden="true" />
                Tersimpan
              </>
            ) : (
              'Simpan'
            )}
          </Button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/**
 * Which row to show when one platform carries MORE THAN ONE queue row.
 *
 * This is not hypothetical: a Content can owe the same platform on two
 * different accounts (the upsert dedupe key includes accountId), and 002-C
 * really has two Threads rows — a legacy one with no stage progress beside a
 * fully recorded one. `rows.find` showed whichever the server listed first,
 * so the finished row — with its Open buttons — was invisible behind a blank
 * duplicate.
 *
 * The rule is stage progress: the row furthest along wins. Stages are the one
 * thing both rows measure the same way, the badge and stepper both read from
 * them, and a tie (neither has any progress) falls back to input order.
 *
 * `PublicationRowView.stages` carries full StageRecords, but status is all the
 * precedence needs; `isSettled`-style statuses that hide work behind a
 * technicality are deliberately NOT skipped — a row whose only progress is
 * 'not_applicable' has made no real progress and must not outrank one that has.
 */
function pickRowForPlatform(rows: PublicationRowView[], platform: string): PublicationRowView | undefined {
  const candidates = rows.filter((r) => r.platform === platform)
  if (candidates.length <= 1) return candidates[0]
  const progressOf = (r: PublicationRowView) =>
    r.stages.filter((s) => s.status === 'completed').length
  return [...candidates].sort((a, b) => progressOf(b) - progressOf(a))[0]
}


/**
 * One accordion row per platform in the FIXED order — always all four.
 *
 * Mapping over `rows` alone meant a row existed only where a queue row did, so
 * the order followed whatever the server happened to return and a platform with
 * nothing queued simply vanished. The four columns are learned once from the
 * order, and a platform's absence is information too ("nothing owed here"), so
 * the list comes from `PLATFORM_CHIP_ORDER` — the same constant the left-hand
 * cards render from, so the two cannot disagree about which row is which.
 *
 * `tiktok` never has a queue row: it is the SOURCE, and Auto Schedule copies
 * FROM it. It is rendered from the Content's TikTok Unggahan instead, as a
 * single finished step — see `TIKTOK_SOURCE_ROW`.
 */
const TIKTOK_UPLOAD_ONLY_HINT =
  'Belum bisa keranjang — hanya upload organik, tidak masuk jadwal keranjang'

function TikTokCartStatusBadge({
  status,
}: {
  status?: TikTokCartReadinessStatus | null
}) {
  if (status === 'not_ready') {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <Badge variant="secondary" size="sm">
              Upload saja
            </Badge>
          </span>
        </TooltipTrigger>
        <TooltipContent>{TIKTOK_UPLOAD_ONLY_HINT}</TooltipContent>
      </Tooltip>
    )
  }
  if (status === 'ready') {
    return (
      <Badge variant="outline" size="sm" className="text-muted-foreground">
        Bisa keranjang
      </Badge>
    )
  }
  return null
}

export function AutoSchedulePlatformRows({
  rows,
  sourceUpload,
  publishedUploads,
  platformAccounts,
  identityChosen,
  deviceSlot,
  contentId,
  busy,
  canEdit,
  captionReady,
  commentReady,
  materialReady,
  onAutoPost,
  onAutoSource,
  onManual,
  onManualSource,
  onEditCart,
  onOpenFailureDetail,
  onScheduleAllPlatforms,
  onCancelSchedule,
  crossPostSetting,
  tiktokCartStatus,
}: {
  rows: PublicationRowView[]
  /** The Content's TikTok publication, when it has one. */
  sourceUpload?: SourceUpload
  /**
   * Platforms this Content is already out on, with the Akun that posted them —
   * what lets a row with no queue show the same facts a finished queue row
   * does, instead of going blank. Omitted, every such row reads as "no
   * account", which would accuse the finished ones.
   */
  publishedUploads?: PublishedUploadView[]
  /**
   * Which platforms have an Akun carrying the Content's chosen handle.
   *
   * The same map the left-hand chips render from, so a platform cannot be
   * `Waiting` on one side of the panel and `No Account` on the other — that
   * disagreement is what this shared source exists to prevent (2026-09-26).
   */
  platformAccounts?: Record<string, boolean>
  /** Whether a handle has been chosen at all; false reads "Pilih akun dulu". */
  identityChosen?: boolean
  /** Physical mobile device slot bound to this Content's Akun identity, when any. */
  deviceSlot?: AccountDeviceSlotSummary | null
  /** Instagram cross-post preference configured for the Content's chosen identity. */
  crossPostSetting?: { instagramToFacebook: boolean; instagramToThreads: boolean } | null
  /** Cart readiness of the Content's active TikTok account. */
  tiktokCartStatus?: TikTokCartReadinessStatus | null
  /** The selected Content — a row-less step's button reports itself by name. */
  contentId?: string
  busy: boolean
  canEdit: boolean
  /**
   * The draft has a caption, and for the comment stage a written word (2026-09-24).
   *
   * Each STAGE reads its own gate, not one flag for the pair (2026-09-26): a
   * Content whose caption is written but whose comment is not still needs its
   * posting button, and one flag blocked it.
   */
  captionReady: boolean
  commentReady: boolean
  /**
   * Both gates at once — for the paths that owe no particular stage, like a
   * Comment step on a platform whose main post was recorded outside the queue.
   */
  materialReady: boolean
  onAutoPost: (rowId: string, kind?: StageKind) => void
  /** Schedule TikTok through Mobile MCP (creates/reuses a TikTok queue row on demand). */
  onAutoSource?: () => void
  onManual: (rowId: string, kind: StageKind) => void
  /**
   * Record the TikTok source publication (2026-09-25).
   *
   * A separate callback because the source is not a queue row: it has no id to
   * dispatch, and the dialog it opens is the backfill form rather than the
   * per-stage manual recorder the other rows use.
   */
  onManualSource: () => void
  /**
   * Open the cart-only recorder for the TikTok publication (2026-09-30).
   *
   * Lives in the Workspace, not here: the dialog is modal and needs to sit
   * above the whole panel, and the panel is one of three panes inside another
   * Dialog — which is exactly the stacking problem `TiktokBackfillDialog`
   * documents when it reaches for `z-[60]`.
   */
  onEditCart: () => void
  /** Opens the failure detail & last phone screenshot dialog for a failed/unknown stage. */
  onOpenFailureDetail?: (row: PublicationRowView, stage: StageRecord) => void
  /** Schedules all remaining Mobile MCP platforms for this Content into one 1-hour account block. */
  onScheduleAllPlatforms?: () => void
  /** Requests cancellation of an unclaimed scheduled Mobile MCP upload. */
  onCancelSchedule?: (queueId: string, kind?: StageKind) => void
}) {
  const noteExpansion = useScrollExpandedPlatformIntoView()
  const [clockNow, setClockNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  const autoCrossPostTargets = [
    crossPostSetting?.instagramToFacebook ? 'Facebook' : null,
    crossPostSetting?.instagramToThreads ? 'Threads' : null,
  ].filter((value): value is string => value !== null)

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Platform</h3>
        {canEdit && deviceSlot && identityChosen && onScheduleAllPlatforms && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy}
            onClick={onScheduleAllPlatforms}
            title="Jadwalkan semua platform akun ini sekaligus dalam 1 blok sesi 1 jam (jeda 15 menit)"
          >
            <CalendarClockIcon className="size-3.5" aria-hidden="true" />
            Jadwalkan Semua Platform
          </Button>
        )}
      </div>
      {autoCrossPostTargets.length > 0 && (
        <p className="text-muted-foreground mb-1 text-xs">
          Auto-post cukup sampai Instagram — {autoCrossPostTargets.join(' & ')} tayang otomatis lewat cross-post IG.
        </p>
      )}
      <Accordion
          type="single"
          collapsible
          className="w-full space-y-3 border-0"
          onValueChange={noteExpansion}
        >
          {PLATFORM_CHIP_ORDER.map((platform) => {
            if (platform === 'tiktok') {
              const tiktokRow = !sourceUpload ? pickRowForPlatform(rows, 'tiktok') : undefined
              if (tiktokRow) {
                return (
                  <PlatformAccordionRow
                    key={tiktokRow.id}
                    row={tiktokRow}
                    busy={busy}
                    canEdit={canEdit}
                    captionReady={captionReady}
                    commentReady={commentReady}
                    tiktokCartStatus={tiktokCartStatus}
                    onAutoPost={onAutoPost}
                    onManual={() => onManualSource()}
                    onOpenFailureDetail={onOpenFailureDetail}
                    onCancelSchedule={onCancelSchedule}
                  />
                )
              }
              return (
                <TiktokSourceRow
                  key={platform}
                  upload={sourceUpload}
                  canEdit={canEdit}
                  busy={busy}
                  identityChosen={identityChosen === true}
                  hasAccount={platformAccounts?.tiktok === true}
                  captionReady={captionReady}
                  deviceSlot={deviceSlot}
                  tiktokCartStatus={tiktokCartStatus}
                  clockNow={clockNow}
                  onAutoSource={onAutoSource}
                  onManualSource={onManualSource}
                  onEditCart={onEditCart}
                />
              )
            }
            const crossPostedFromInstagram =
              (platform === 'facebook' && crossPostSetting?.instagramToFacebook === true) ||
              (platform === 'threads' && crossPostSetting?.instagramToThreads === true)
            // See pickRowForPlatform: one platform CAN carry several rows
            // (different accounts), and order-of-arrival must not decide.
            const row = pickRowForPlatform(rows, platform)
            if (row) {
              return (
                <PlatformAccordionRow
                  key={row.id}
                  row={row}
                  busy={busy}
                  canEdit={canEdit}
                  captionReady={captionReady}
                  commentReady={commentReady}
                  crossPostedFromInstagram={crossPostedFromInstagram}
                  onAutoPost={onAutoPost}
                  onManual={onManual}
                  onOpenFailureDetail={onOpenFailureDetail}
                  onCancelSchedule={onCancelSchedule}
                />
              )
            }
            // No queue row: either already out there, or no Akun to post from.
            // The two are told apart by whether an Unggahan exists — and the
            // published one is rendered with the Akun and date it was posted
            // with, so it reads as FINISHED rather than as an empty row.
            return (
              <NoQueueRow
                key={platform}
                platform={platform}
                contentId={contentId}
                busy={busy}
                canEdit={canEdit}
                materialReady={materialReady}
                commentReady={commentReady}
                crossPostedFromInstagram={crossPostedFromInstagram}
                onManual={onManual}
                upload={(publishedUploads ?? []).find((u) => u.platform === platform)}
                // Whether this platform has an Akun carrying the name the operator
                // chose — NOT whether the Content has a TikTok publication. Those
                // were the same question while TikTok was the gate; they are not
                // now (2026-09-26), and reading the old one left every row saying
                // "Pilih akun dulu" moments after a name was picked.
                hasAccount={(platformAccounts?.[platform] ?? false) === true}
                identityChosen={identityChosen === true}
              />
            )
          })}
        </Accordion>
    </div>
  )
}

/**
 * Bring a platform's expanded card into view, when expanding it leaves it
 * outside the pane.
 *
 * Requested 2026-09-27. The panel is a scroller of its own (`workspace-tabs.tsx`
 * `overflow-y-auto` on the active `TabsContent`), and the four platform cards run
 * well past its bottom — `threads` and `facebook` were reachable only by
 * scrolling, and expanding a card that sat at the very edge left its steps
 * split across the fold with nothing indicating there was more.
 *
 * Two things this must get right, both of which cost a wrong first version:
 *
 *  - **WHEN.** The accordion animates its height with CSS
 *    (`data-open:animate-accordion-down`). Scrolling in `onValueChange` measures
 *    the content mid-animation, when the card is still far shorter than it will
 *    be — the target offset is computed against a height that no longer exists,
 *    and the card lands short by roughly the part that has not unfolded yet. So
 *    the scroll is deferred until the height has settled — `watchForSettledHeight`.
 *  - **WHETHER.** A card already fully inside the pane is left alone. Scrolling
 *    on every expand would yank the pane even when nothing was off-screen, which
 *    reads as the panel moving under the pointer for no reason. This is checked
 *    after the animation for the same reason as the timing above: the card's
 *    real extent does not exist until then.
 *  - **HOW.** Smoothly, and never at all under `prefers-reduced-motion` — see
 *    `scrollBehavior`.
 */
function useScrollExpandedPlatformIntoView() {
  return useCallback((value: string) => {
    // `''` is the COLLAPSED value of a `collapsible` accordion — clicking the
    // open card shuts it. Nothing to follow, and scrolling on a close would
    // jump the pane back up for no reason.
    if (value) scrollPlatformCardIntoView(value)
  }, [])
}

/**
 * Scroll `platform`'s card fully into view once its open animation has settled.
 *
 * Called from `onValueChange`, which fires BEFORE the height animation runs, so
 * the work is deferred twice over: past the frame in which Radix sets
 * `data-open`, and past the animation itself. The second one is the one that
 * matters — measuring mid-animation gives an offset computed from a height the
 * card no longer has, and it lands short by whatever has not unfolded yet.
 *
 * The listener is `{ once: true }` on the CONTENT, not the trigger: the
 * animation runs on the content element, and a `scrollIntoView` on the trigger
 * alone would only ever bring the header into view, leaving the steps — the
 * reason the card was opened — below the fold.
 */
function scrollPlatformCardIntoView(platform: string) {
  requestAnimationFrame(() => {
    const item = document.querySelector<HTMLElement>(
      `[data-platform="${platform}"][data-state="open"]`,
    )
    // The card is gone (the Content was switched mid-animation). Nothing to do,
    // and the listener would otherwise sit on a detached node forever.
    if (!item) return
    const content = item.querySelector<HTMLElement>('[data-slot="accordion-content"]')
    if (!content) {
      scrollCardFullyIntoView(item)
      return
    }
    // The visibility check happens only once the card has its real height — NOT
    // on the first frame. That is the whole fix, and the first version got it
    // backwards: one frame in, the card is still at ~0 height, so a card sitting
    // in the middle of the pane measures as fully visible and returned early,
    // never scrolling at all. It looked like it worked for `facebook` (whose
    // collapsed header already hangs past the fold) and did nothing for
    // `threads`, which is the same bug wearing two faces (2026-09-27).
    //
    // Waiting is done by WATCHING the animation, not by listening for its end
    // event. `animationend` only fires if the listener is attached while the
    // animation is still running, and it often is not: the accordion is 0.2s,
    // the listener is attached a frame later, and anything that delays that
    // further — a slow paint, a second card opening, the operator clicking
    // quickly — means the event has already gone and never arrives. The card
    // then sits unfolded below the fold forever. Verified in the browser:
    // `getAnimations()` came back empty on a card that was visibly open.
    watchForSettledHeight(item, content)
  })
}

/**
 * Wait for `content` to finish unfolding, however it finishes.
 *
 * Polls the element's height rather than waiting on `animationend`, so a card
 * that is ALREADY open when this is called is handled just as well as one still
 * animating. The comparison is against the height the content settles at, which
 * is the only thing that matters here — the card is fully visible or it is not.
 *
 * The loop is bounded on purpose. Closing a card again before it has finished
 * opening UNMOUNTS its content, and a detached element measures 0 forever: the
 * height test above can never pass, so an unbounded poll would keep running for
 * the life of the tab — one per quick open-then-close, each forcing a layout on
 * every frame.
 */
function watchForSettledHeight(item: HTMLElement, content: HTMLElement) {
  let lastHeight = -1
  let stableFrames = 0
  let emptyFrames = 0
  const finish = () => {
    // Re-checked here rather than up front: another card may have opened, or
    // the operator may have scrolled away in the meantime, and yanking them back
    // would be worse than the original problem.
    if (!document.contains(item) || isFullyVisible(content)) return
    scrollCardFullyIntoView(content)
  }
  const tick = () => {
    // The card was closed again, or the Content was switched, before it settled.
    if (!document.contains(item) || !document.contains(content)) return
    const height = content.getBoundingClientRect().height
    if (height <= 0) {
      // Zero is also what the content measures for the first frame or two of the
      // animation, hence the grace period instead of an immediate return. Once
      // the card is clear it is never going to have a height, there is nothing to
      // scroll to, and polling further is pure cost.
      emptyFrames += 1
      if (emptyFrames > 10) return
    } else {
      emptyFrames = 0
    }
    // Two identical readings in a row means the height has stopped changing:
    // either the animation finished, or it was never running.
    if (height > 0 && Math.abs(height - lastHeight) < 0.5) {
      stableFrames += 1
      if (stableFrames >= 2) {
        finish()
        return
      }
    } else {
      stableFrames = 0
    }
    lastHeight = height
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/**
 * Put the whole card in view.
 *
 * `block: 'end'` is the entire reason the card moves at all, and the obvious
 * choice — `nearest`, meaning "shift as little as possible" — does nothing here.
 * The reason is worth recording because it looks like broken code rather than a
 * wrong argument: a card whose HEADER is inside the pane is already "as visible
 * as it can get" by that rule, even when every step below it hangs off the
 * bottom. Measured in the browser on 008-S: `nearest` moved 0px, `end` 147px,
 * `center` 252px.
 *
 * `end` rather than `center` because the header is the thing the operator just
 * clicked: centring a short card pushes that header above the top of the pane,
 * hiding the very row that was opened.
 *
 * `smooth` because the default — `auto` — resolves to an instant jump in Chrome,
 * and the card it moves is one the operator is looking at: the pane teleports
 * under them just as the accordion finishes unfolding, which reads as a glitch
 * rather than as the panel making room (reported 2026-09-27).
 *
 * `prefers-reduced-motion` is honoured because this is motion nobody asked for
 * — it is the app moving the viewport out from under the pointer, and for
 * someone who has asked the OS to stop non-essential movement that is exactly
 * the kind that has to stop too.
 */
function scrollCardFullyIntoView(content: HTMLElement) {
  content.scrollIntoView({ block: 'end', behavior: scrollBehavior() })
}

function scrollBehavior(): ScrollBehavior {
  if (typeof window === 'undefined') return 'auto'
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

/** Whether the element sits inside its scroll parent without being clipped. */
function isFullyVisible(el: HTMLElement): boolean {
  const parent = el.closest<HTMLElement>('[data-slot="tabs-content"]')
  if (!parent) return true
  const p = parent.getBoundingClientRect()
  const e = el.getBoundingClientRect()
  return e.top >= p.top && e.bottom <= p.bottom
}

/**
 * TikTok: the Content's own publication, shown as a single step.
 *
 * It has no queue row and never will — copying starts FROM TikTok, so there is
 * nothing to dispatch. What CHANGED on 2026-09-25 is when the publication is
 * recorded: the upload form no longer asks for it (ADR-0032), so a Content can
 * sit here with nothing recorded yet. The row is therefore lit in both states —
 * it is the one row that is never greyed, because it is the only place the
 * recording can happen — and the step reads `completed` only once an Unggahan
 * exists.
 *
 * The `Post` menu appears only in that empty state. With a publication already
 * recorded there is nothing left to offer but `Open`, which every finished row
 * already has.
 *
 * An ARCHIVED source Akun is still NAMED — `Arsip Akun` retires an account, it
 * does not erase it (CONTEXT.md). Hiding the name would lose the one fact the
 * operator needs to fix it: which identity has to be reactivated.
 *
 * The BADGE, though, stays a work status. `Archived` described the ACCOUNT, and
 * a badge answers "how far along is this work" — two different questions. The
 * account's state is told where it belongs: the `@name` stays visible, and a
 * step that CANNOT proceed says so (see `blockedStepSubtitle`). Putting it in
 * the badge also hid the real answer, since an archived Akun whose comment is
 * still owed must read as work in progress, not as an account attribute.
 *
 * A DONE step no longer repeats the archive state at all (2026-09-22, by
 * request): the work happened, so the retired identity is history rather than a
 * problem, and the line carries its date and clock alone.
 */
function TiktokSourceRow({
  upload,
  canEdit,
  busy,
  identityChosen,
  hasAccount,
  captionReady,
  deviceSlot,
  tiktokCartStatus,
  clockNow,
  onAutoSource,
  onManualSource,
  onEditCart,
}: {
  upload?: SourceUpload
  canEdit: boolean
  busy: boolean
  /** Whether a handle has been chosen for this Content at all. */
  identityChosen?: boolean
  /** A live TikTok Akun carries the chosen handle, not merely a peer-platform account. */
  hasAccount: boolean
  /** Caption gate for Auto Mobile MCP scheduling (Manual backfill does not require it). */
  captionReady?: boolean
  /** Physical mobile device bound to this Content's Akun identity. */
  deviceSlot?: AccountDeviceSlotSummary | null
  /** Cart readiness of the Content's active TikTok account. */
  tiktokCartStatus?: TikTokCartReadinessStatus | null
  clockNow?: number
  /** Schedule TikTok through Mobile MCP on the bound HP. */
  onAutoSource?: () => void
  /** Record the source publication. Wired to the existing backfill dialog. */
  onManualSource: () => void
  /** Open the cart-only recorder (request 2026-09-30). */
  onEditCart: () => void
  /** Opens the failure detail & last phone screenshot dialog for a failed/unknown stage. */
  onOpenFailureDetail?: (row: PublicationRowView, stage: StageRecord) => void
}) {
  const logo = platformLogo('tiktok')
  const mobileAutoReady = Boolean(deviceSlot && hasAccount && onAutoSource)
  const autoReasonCode = mobileAutoReady
    ? isDeviceSlotLive(deviceSlot, clockNow)
      ? 'ready'
      : 'device_offline'
    : SOURCE_UNSUPPORTED
  /**
   * Dimmed exactly when the row has nothing to offer.
   *
   * Same rule the other rows follow, and this one used to be the exception: the
   * source row was never dimmed at all, so a Content with no handle yet showed
   * one bright card above three grey ones and read as the one that was ready
   * (reported 2026-09-26). Nothing here is actionable until an identity exists,
   * so it reads the same as its siblings until one does.
   */
  const idle = !upload && (!identityChosen || !hasAccount)
  /**
   * Whether this publication still owes cart work (request 2026-09-29).
   *
   * Deliberately NOT a claim that the cart is empty. A post uploaded today has
   * no cart entry for days, so "not yet confirmed" is the normal state of a
   * fresh upload — the badge exists to make that visible and filterable, not to
   * accuse anyone of having forgotten. That is also why it waits for a
   * publication to exist: there is nothing to put in a cart before the post is
   * out.
   *
   * Read through the shared `cartCountIsComplete`, the same module the
   * /uploaded `Keranjang TikTok` column reads per product, so the badge and
   * the column can never disagree about one row.
   */
  const isUploadOnly = tiktokCartStatus === 'not_ready'
  const cartPending =
    !isUploadOnly && upload
      ? !cartCountIsComplete({
          productCount: upload.productCount,
          cartProductIds: upload.cartProductIds,
          cartConfirmed: upload.cartConfirmed,
        })
      : false
  return (
    <AccordionItem
      value="tiktok"
      data-platform="tiktok"
      className={`bg-card border-border dark:bg-muted/70 rounded-3xl border px-2 ${idle ? 'opacity-60' : ''} **:data-[slot=accordion-content]:p-0! **:data-[slot=accordion-content]:[&_a]:no-underline!`}
    >
      <AccordionTrigger className="items-center px-1 py-3 font-semibold hover:no-underline">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <PlatformIconTile platform="tiktok" logo={logo} />
          <span className="min-w-0 truncate capitalize">tiktok</span>
          {/* No Akun name here, and none on the rows below either (2026-09-26).
              A Content is locked to ONE handle, shown once in the Account
              field above; repeating it per platform was only ever consistent
              by accident, and became visibly inconsistent as soon as one
              platform's Unggahan carried a different spelling than the rest. */}
          {/* `Completed` only once the publication EXISTS (2026-09-25). The
              step used to be marked completed unconditionally on the reasoning
              that "a card only exists once the Content is out there" — true
              while the TikTok pair was a required field on the upload form,
              and false now that a Content is created first and reported
              afterwards. A green Completed badge over "Tanggal tayang belum
              tercatat" claimed work that had not happened, and contradicted
              the greyed platforms right below it. */}
          {upload ? (
            <Badge variant={BADGE_STATES.completed.variant} size="sm">
              {BADGE_STATES.completed.label}
            </Badge>
          ) : identityChosen && !hasAccount ? (
            <Badge variant="destructive-light" size="sm">No Account</Badge>
          ) : identityChosen ? (
            /* `Waiting` — the panel's own word for "not done yet", the same
               state a queue row sits in before it is approved. Only meaningful
               once a handle is chosen: without one there is nothing to wait
               FOR, which is the next case. */
            <Badge variant={BADGE_STATES.waiting.variant} size="sm">
              {BADGE_STATES.waiting.label}
            </Badge>
          ) : (
            /* No handle chosen, so this row cannot say what it is waiting for
               — the same three-way split the target rows use. It was reading
               `Waiting` unconditionally, which told the operator their Content
               was queued against an identity that did not exist yet
               (reported 2026-09-26).

               Wrapped in a Tooltip exactly as the target rows wrap theirs: the
               dimmed row has no hover of its own, so the explanation has to
               ride along, or a greyed platform gives no clue what would
               un-grey it. The span takes the hover because the
               AccordionTrigger button under it would swallow it. */
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Badge variant="secondary" size="sm">
                    Pilih akun dulu
                  </Badge>
                </span>
              </TooltipTrigger>
              <TooltipContent>Pilih username di atas Caption terlebih dahulu</TooltipContent>
            </Tooltip>
          )}
          {/* The cart, as a SECOND badge beside the work status — not folded
              into it. `Completed` answers "did the post go out", and it did;
              overwriting it with the cart state would make a published post
              read as a failure, which is the opposite of what the operator
              needs to see (request 2026-09-29).

              The label is the SAME words the save confirmation uses
              ("Belum Ada Keranjang", 2026-10-01). They are one state shown in
              two places — the dialog says it when the operator saves, this
              badge says it afterwards until the cart is filled — so two
              spellings would have made the reader wonder whether they were
              looking at the same thing.

              `warning-light` is the same tone as `Waiting`, deliberately: this
              is outstanding work, not a problem with the post. The Tooltip
              wrapper and its `span` are the same pattern as "Pilih akun dulu"
              above, for the same reason — the `AccordionTrigger` underneath
              swallows hover. */}
          {(upload || (identityChosen && hasAccount)) && (
            <TikTokCartStatusBadge status={tiktokCartStatus} />
          )}
          {cartPending && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Badge variant={BADGE_STATES.waiting.variant} size="sm">
                    Belum Ada Keranjang
                  </Badge>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {upload!.productCount - upload!.cartProductIds.length > 0
                  ? `${upload!.productCount - upload!.cartProductIds.length} produk belum dimasukkan ke keranjang TikTok — bisa dilengkapi kapan saja.`
                  : 'Produk belum dicentang masuk keranjang TikTok — bisa dilengkapi kapan saja.'}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </AccordionTrigger>
      <AccordionContent className="h-auto! px-2 pt-0 pb-4">
        {/* Same stepper as the target rows — same box, same indicator styles,
            same `Post`-era typography (title 16px `leading-none`, date 12px,
            8px apart). A hand-rolled `<span>` imitation here would drift the
            moment any of those choices change again; the primitive cannot.
            `value` is 1 with no `onValueChange`: the step is completed by fact,
            not by clicking, and there is nothing to select. */}
        <div className="bg-muted/60 rounded-2xl p-4">
          <Stepper
            orientation="vertical"
            value={1}
            indicators={{
              completed: <CheckIcon className="size-3.5" />,
              failed: <TriangleAlertIcon className="size-3.5" />,
            }}
          >
            <StepperNav className="w-full">
              {/* `group-data-[orientation=vertical]/stepper-nav:flex-row!` is the
                  same override the target rows carry, and for the same reason:
                  the primitive stacks a vertical stepper's children, so without
                  it the Open button drops to its own line under the step
                  instead of sitting beside it. The `!` is what actually wins —
                  the primitive's rule has equal specificity and is emitted
                  later. */}
              <StepperItem
                step={1}
                completed={!!upload}
                className="group-data-[orientation=vertical]/stepper-nav:flex-row! relative items-start"
              >
                {/* `min-w-0 flex-1` is what pushes the Open button to the right
                    edge, exactly as on the target rows below. Without it the
                    trigger shrinks to its text, and since the item is `flex-row`
                    the button lands immediately after the title — centred, not
                    aligned with every other platform's. `min-w-0` lets a long
                    date truncate instead of forcing the row wider. */}
                <StepperTrigger className="min-w-0 flex-1 items-start gap-2.5 pb-0">
                  <StepperIndicator className="data-[state=completed]:bg-success data-[state=completed]:text-white">
                    1
                  </StepperIndicator>
                  <div className="mt-0.5 flex flex-col gap-2 text-left">
                    <StepperTitle className="text-base leading-none">Posting</StepperTitle>
                    <StepperDescription className="text-xs">
                      {/* "Menunggu", the same word every other step in this panel
                          uses while its work is outstanding (stageSubtitle's
                          fallback, and blockedStepSubtitle's healthy case).
                          "Tanggal tayang belum tercatat" named the wrong thing:
                          there is no date waiting to be filled in — there is no
                          PUBLICATION yet. The TikTok row is read first, so its
                          wording set the pattern for everything under it
                          (2026-09-26). */}
                      {upload ? doneStepSubtitle(upload.uploadedAt) : 'Menunggu'}
                    </StepperDescription>
                  </div>
                </StepperTrigger>
                {/* The two actions, `Keranjang` then `Open`, in ONE flex row so
                    they sit side by side with a gap instead of butting against
                    each other (request 2026-09-30). `ml-auto` pushes the pair to
                    the right edge — `StepperTrigger` above carries `flex-1`, so
                    without it the buttons would hug the title.

                    `Keranjang` comes FIRST so the work that is still owed is the
                    first thing the eye lands on, and `Open` — a read, and the
                    one both rows already had — stays at the outer edge where it
                    has always been.

                    Neither is inside the badge, and neither is inside
                    `StepperTrigger`: that trigger is a button, and a button
                    inside a button is invalid HTML that also fights the row's
                    own expand behaviour. Both are siblings for that reason.

                    `Keranjang` appears only while the cart is INCOMPLETE, so a
                    settled row carries nothing extra and nothing suggests there
                    is still work. `canEdit` gates it like every other writing
                    control; a viewer sees the badge but not the action. */}
                <div className="ml-auto flex shrink-0 items-center gap-2">
                  {upload && canEdit && cartPending && (
                    <Button size="sm" variant="outline" onClick={onEditCart}>
                      Keranjang
                    </Button>
                  )}
                  {/* `Open` — the same one the target rows and the finished
                      no-row rows offer. Shown for an archived Akun too:
                      archiving retires the identity, not the post; looking at a
                      publication is a read. Gated only on the URL existing: the
                      column is required on an Unggahan, but a legacy row can
                      still carry an empty one. */}
                  {upload?.linkUpload && (
                    <Button asChild size="sm" variant="outline">
                      <a
                        href={upload.linkUpload}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="no-underline hover:no-underline"
                      >
                        Open
                        <ExternalLinkIcon aria-hidden="true" />
                      </a>
                    </Button>
                  )}
                </div>
                {/* The Post menu, offered on the SOURCE row too since
                    2026-09-25. It used to be withheld here on the grounds that
                    every action would be a lie — true while the TikTok pair was
                    a required field on the upload form, because then this row
                    could only exist after the publication was already recorded.
                    Now that a Content is created first and reported afterwards,
                    the row that OWNS the recording has to carry the control that
                    records it, or the form has no home at all.

                    Auto stays disabled and says why: `API_SERVABLE_PLATFORMS`
                    is Threads and Facebook only, so an enabled Auto here would
                    promise a dispatch the engine cannot make. Showing it greyed
                    matches how the Comment step presents its own pending Auto
                    (`COMMENT_AUTO_PENDING`). */}
                {!upload && canEdit && (
                  <PostMenu
                    busy={busy}
                    autoReasonCode={autoReasonCode}
                    autoDisabled={!mobileAutoReady || !captionReady}
                    triggerDisabled={!identityChosen || !hasAccount}
                    manualDisabled={!identityChosen || !hasAccount}
                    disabledReason={!identityChosen || !hasAccount ? blockedFor(!identityChosen, hasAccount) : null}
                    onAuto={mobileAutoReady ? onAutoSource : undefined}
                    onManual={onManualSource}
                  />
                )}
              </StepperItem>
            </StepperNav>
          </Stepper>
          {isUploadOnly && (
            <p className="text-muted-foreground border-border/60 mt-3 border-t pt-2.5 text-xs">
              {TIKTOK_UPLOAD_ONLY_HINT}
            </p>
          )}
        </div>
      </AccordionContent>
    </AccordionItem>
  )
}

/** Which steps a platform owes — the same rule every other row reads. */
function kindsFor(platform: string): StageKind[] {
  return stagesForPlatform(platform)
}

/**
 * What a step on a row with no queue says underneath its title.
 *
 * `Menunggu` in every state, because that is the only thing true of all of
 * them: the work is outstanding. The step is not going to arrive on its own, but
 * neither is anything else about the row — the badge above already names WHICH
 * block applies (Pilih akun dulu / No Account / Waiting), so repeating it here
 * as a sentence only made the stepper read like a warning instead of a step
 * (2026-09-26).
 */
function blockedStepSubtitleFor(): string {
  return 'Menunggu'
}

/**
 * Why the Post button on that same step is inert.
 *
 * The tooltip is the right home for this one and the step description is not:
 * a disabled control needs to say what will un-disable it, and a step that is
 * merely outstanding does not (2026-09-26).
 */
function blockedFor(noNameYet: boolean, hasAccount: boolean): string {
  if (noNameYet) return 'Pilih username di atas Caption terlebih dahulu'
  if (!hasAccount) return 'Belum ada Akun dengan username ini di platform ini'
  return 'Isi Caption dulu'
}

/**
 * A platform in the fixed order with no queue row — in one of TWO very
 * different situations, which is why it takes the Content's Unggahan:
 *
 * - ALREADY OUT THERE. The Content has an Unggahan for this platform, so
 *   `buildQueue` skipped it and there is genuinely nothing to do. This is the
 *   SAME fact `TiktokSourceRow` renders — a publication that happened — so it
 *   renders the same way: an undimmed row with a `Completed` badge, a finished
 *   stepper naming the Akun and the date, and an `Open` at the right edge.
 *   Dimming it said "nothing here" about a platform that is done, and the
 *   operator read that as "not finished" — the opposite of the truth.
 * - NO AKUN. Nothing matches the source identity on this platform, so no row
 *   could be built. This one NEEDS ACTION (someone has to register the account),
 *   and the old rendering hid it behind the same dimmed "nothing here" as the
 *   finished case. It keeps the dimming — there is still no work queued — but
 *   carries a badge naming the reason.
 *
 * The dimming is now the thing that tells the two apart, which is what it
 * should always have been: dim means "no queue AND no publication", not merely
 * "no queue".
 *
 * Only a caller that knows which platforms are published can ask for this; a
 * caller that does not pass it gets the "No Akun" rendering, which is the
 * conservative one — it names a missing account rather than claiming a
 * publication it cannot see.
 */
function NoQueueRow({
  platform,
  upload,
  hasAccount,
  identityChosen,
  busy,
  canEdit = false,
  materialReady,
  commentReady,
  crossPostedFromInstagram,
  contentId,
  onManual,
}: {
  platform: string
  /** Builds the stand-in key a row-less step's Post button reports itself with. */
  contentId?: string
  upload?: PublishedUploadView
  /** This platform has an Akun carrying the name the operator chose. */
  hasAccount?: boolean
  /** The operator has picked a name at all — false = nothing to look up yet. */
  identityChosen?: boolean
  busy: boolean
  canEdit?: boolean
  /** The shared draft's own gates — an owed step needs its copy written. */
  materialReady?: boolean
  commentReady?: boolean
  /** True when Instagram auto cross-post covers this platform for this identity. */
  crossPostedFromInstagram?: boolean
  /**
   * Record this platform's main post by hand.
   *
   * Present even though nothing is postable yet: a row that will need this
   * button is better off showing it inert, naming its gate, than hiding it and
   * leaving the operator to wonder where the action went (2026-09-26).
   */
  onManual: (platform: string, kind: StageKind) => void
}) {
  const logo = platformLogo(platform)
  // Published: identical treatment to the TikTok source row, because it is the
  // identical situation. Not a shared component — the two take different input
  // shapes (a SourceUpload vs a PublishedUploadView) and unifying those would
  // mean reshaping one of the callers for no gain in behaviour.
  if (upload) {
    // HOW MANY steps this platform owes comes from `stagesForPlatform`, the same
    // rule the queue builder and every other row use. Threads and Facebook owe
    // Posting AND Comment; Shopee owes only Posting. Hardcoding one step here
    // (as an earlier revision did) made a Threads row claim `Completed` on the
    // strength of its post alone — the exact bug the stage model exists to
    // prevent.
    const kinds = stagesForPlatform(platform)
    // What is KNOWN for certain: the Unggahan proves the main post went out.
    // Nothing else is recorded outside the queue row, so a second step can only
    // be reported as still owed, never as done — claiming otherwise would invent
    // a completion nobody recorded.
    const stages = kinds.map((kind) => ({
      kind,
      status: (kind === 'main' ? 'completed' : 'pending') as StageStatus,
    }))
    // The Unggahan is the FACT the whole branch turns on: the main post went
    // out, so the comment stage is never waiting for it. Read out of the stage
    // list — the same `status === 'completed'` lookup the queue-row branch does
    // (line ~1755) — rather than hardcoded, so the badge, the stepper and the
    // gate cannot disagree about what is finished.
    //
    // It must NOT come from `kind === 'main'`: that expression answers "is THIS
    // stage done", and passing it as `mainCompleted` made the comment step
    // answer about ITSELF — a row whose posting was finished and recorded still
    // said "Lakukan Posting Dulu" (008-S, reported 2026-09-27).
    const mainCompleted = stages.find((s) => s.kind === 'main')?.status === 'completed'
    const badge = badgeFor(overallLabel(stages, platform).tone)
    // Which step the stepper highlights: the first one still owed, or the last
    // when nothing is. Hardcoding 1 (as an earlier revision did) highlighted a
    // step that was already done on every multi-step platform.
    const firstUnfinished = stages.findIndex((s) => s.status !== 'completed')
    const activeStep = firstUnfinished === -1 ? kinds.length : firstUnfinished + 1
    return (
      <AccordionItem
        value={platform}
        data-platform={platform}
        className="bg-card border-border dark:bg-muted/70 rounded-3xl border px-2 **:data-[slot=accordion-content]:p-0! **:data-[slot=accordion-content]:[&_a]:no-underline!"
      >
        <AccordionTrigger className="items-center px-1 py-3 font-semibold hover:no-underline">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            <PlatformIconTile platform={platform} logo={logo} />
            <span className="min-w-0 truncate capitalize">{platform}</span>
            {/* The Akun used to be named in this slot, on every row. The Content
                is locked to ONE handle shown once in the Account field above,
                so this repeated it without adding anything — and read as a
                different account wherever the stored spelling disagreed with the
                handle (reported 2026-09-26). */}
            {/* The badge is a WORK status, from the same `overallLabel` every
                other row uses, so it cannot disagree with the steps below it.
                An archived Akun does NOT override it: `Archived` describes the
                account, and this slot answers "how far along is this work".
                Overriding hid the real answer — a retired account whose comment
                is still owed must read as work in progress. The account's state
                rides on the step description instead. */}
            <Badge variant={badge.variant} size="sm">
              {badge.label}
            </Badge>
          </div>
        </AccordionTrigger>
        <AccordionContent className="h-auto! px-2 pt-0 pb-4">
          {/* The same stepper every other row has, so a platform that finished
              without ever entering the queue looks like one that finished
              through it — which is what it is. `value` is 1 with no
              `onValueChange`: completed by fact, not by clicking. */}
          <div className="bg-muted/60 rounded-2xl p-4">
            <Stepper
              orientation="vertical"
              value={activeStep}
              indicators={{ completed: <CheckIcon className="size-3.5" />, failed: <TriangleAlertIcon className="size-3.5" /> }}
            >
              <StepperNav className="w-full">
                {kinds.map((kind, index) => {
                  const done = kind === 'main'
                  const isLast = index === kinds.length - 1
                  /* The same gate, and the same words, as every other row.
                     `materialReady` arrives here as caption AND comment; the
                     caption half is recovered from it because a two-stage
                     platform with no comment can never be `materialReady`, so
                     "material AND comment" is exactly "caption". A one-stage
                     platform (Shopee) never had a comment in that flag, and is
                     gated on the caption alone — the rule it has always had.

                     `mainCompleted` is read off the stage list above, not off
                     `done`: the comment step asks whether the POST is out, and
                     on this path it always is — the Unggahan is the proof.
                     Reading it from `done` instead made the comment step answer
                     about ITSELF, so a row whose posting was finished and
                     recorded still said "Lakukan Posting Dulu" (008-S, 2026-09-27). */
                  const blockedReason = stageBlockedReason(kind, {
                    captionReady: kind === 'comment' || materialReady === true,
                    commentReady: commentReady === true,
                    mainCompleted,
                    isTwoStage: kinds.length > 1 || platform === 'threads',
                  })
                  return (
                    <StepperItem
                      key={kind}
                      step={index + 1}
                      completed={done}
                      className={cn(
                        'group-data-[orientation=vertical]/stepper-nav:flex-row! relative items-start',
                        !isLast && 'not-last:flex-1',
                      )}
                    >
                      {/* `min-w-0 flex-1` pushes Open to the right edge, as on
                          every other row. Without it the trigger shrinks to its
                          text and the button lands against the title instead. */}
                      <StepperTrigger
                        className={cn('min-w-0 flex-1 items-start gap-2.5', !isLast && STAGE_GAP)}
                      >
                        <StepperIndicator
                          className={cn(
                            done && 'data-[state=completed]:bg-success data-[state=completed]:text-white',
                          )}
                        >
                          {index + 1}
                        </StepperIndicator>
                        <div className="mt-0.5 flex flex-col gap-2 text-left">
                          <StepperTitle className="text-base leading-none">{STAGE_TITLES[kind]}</StepperTitle>
                          <StepperDescription className="text-xs">
                            {done
                              ? doneStepSubtitle(upload.uploadedAt)
                              : blockedStepSubtitle(upload.accountArchived)}
                          </StepperDescription>
                        </div>
                      </StepperTrigger>
                      {/* The `Open` rides the MAIN step — it links to the post,
                          which is what the main step produced. Placed on the
                          first step so it lands on the same line as before.
                          Gated only on the URL existing: the column is required
                          on an Unggahan, but a legacy row can carry an empty
                          one. Shown for an archived Akun too — looking at a post
                          is a read, and archiving retires posting, not reading. */}
                      {done && upload.linkUpload && (
                        <Button asChild size="sm" variant="outline">
                          <a
                            href={upload.linkUpload}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="no-underline hover:no-underline"
                          >
                            Open
                            <ExternalLinkIcon aria-hidden="true" />
                          </a>
                        </Button>
                      )}
                      {/* A step that is still OWED carries its own action.
                          The main post is done, so its only action is `Open` —
                          but the comment on Threads and Facebook is not, and
                          until it is recorded the row is unfinished. Without a
                          button here the step read as permanently stuck: the one
                          thing left to do on the row had nowhere to start
                          (reported 2026-09-27).

                          `Auto` is the engine's own answer, and it has never
                          been available on this path — the row was written
                          before the queue existed, so no submission was
                          dispatched and none can be. The badge names that
                          rather than implying a link is missing. */}
                      {!done && (
                        <PostMenu
                          busy={busy}
                          autoReasonCode={SOURCE_UNSUPPORTED}
                          autoDisabled
                          triggerDisabled={blockedReason !== null}
                          onManual={() => onManual(`no-row:${contentId ?? ''}:${platform}`, kind)}
                          disabledReason={blockedReason}
                        />
                      )}
                      {/* The connector to the next step — the same one the queue
                          rows draw, and for the same reason: without it two
                          steps read as two unrelated lines. Threads and Facebook
                          owe two steps, so this row needs it too. */}
                      {!isLast && (
                        <StepperSeparator className="bg-border group-data-[state=completed]/step:bg-success absolute inset-y-0 top-7 left-3 -order-1 m-0 -translate-x-1/2 group-data-[orientation=vertical]/stepper-nav:h-[calc(100%-2rem)]" />
                      )}
                    </StepperItem>
                  )
                })}
              </StepperNav>
            </Stepper>
          </div>
        </AccordionContent>
      </AccordionItem>
    )
  }

  // No queue row and nothing published: the platform owes work. WHICH kind of
  // waiting is the whole question, and the answer is the account:
  //
  //  - an Akun carries the name the operator chose → `Waiting`: the post simply
  //    has not gone out, and this row is ready to be scheduled;
  //  - nothing carries that name → `No Account`, and the fix is registering one;
  //  - no name has been chosen at all → `Pilih akun dulu`, and the fix is the
  //    one field above. Reporting `No Account` there would send the operator to
  //    the registry for a name they have not picked yet.
  //
  // All three are dimmed because none of them has anything to act on HERE, but
  // only the last two are dimmed for want of something that does not exist.
  // It used to read "Menunggu TikTok" and point at the TikTok row; TikTok is a
  // peer platform here, not a gate (2026-09-26).
  const noNameYet = !identityChosen
  const isAutoCrossPost = !noNameYet && crossPostedFromInstagram === true
  const badge = noNameYet
    ? { label: 'Pilih akun dulu', variant: 'secondary' as const }
    : isAutoCrossPost
      ? { label: 'Auto dari IG', variant: 'info-light' as const }
      : hasAccount
        ? { label: 'Waiting', variant: 'warning-light' as const }
        : { label: 'No Account', variant: 'destructive-light' as const }
  return (
    <AccordionItem
      value={platform}
      data-platform={platform}
      className={`bg-card border-border dark:bg-muted/70 rounded-3xl border px-2 ${hasAccount || isAutoCrossPost ? '' : 'opacity-60'} **:data-[slot=accordion-content]:p-0! **:data-[slot=accordion-content]:[&_a]:no-underline!`}
    >
      <AccordionTrigger className="items-center px-1 py-3 font-semibold hover:no-underline">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <PlatformIconTile platform={platform} logo={logo} />
          <span className="min-w-0 truncate capitalize">{platform}</span>
          {noNameYet ? (
            /* The badge carries the whole message, and the dimmed row gives it
               no hover of its own, so the explanation rides along in the
               tooltip — otherwise the operator sees a greyed platform with no
               idea what would un-grey it. A span takes the hover because the
               AccordionTrigger button under it would swallow it. */
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Badge variant={badge.variant} size="sm">
                    {badge.label}
                  </Badge>
                </span>
              </TooltipTrigger>
              <TooltipContent>Pilih akun terlebih dahulu</TooltipContent>
            </Tooltip>
          ) : (
            <Badge variant={badge.variant} size="sm">
              {badge.label}
            </Badge>
          )}
        </div>
      </AccordionTrigger>
      {/* The same stepper every sibling has, so a platform that owes work looks
          like a platform that HAS work — the shape of the thing is the same, and
          only its state differs (2026-09-26).

          This body used to hold a paragraph explaining the block instead, which
          made this row the only one on the panel without a stepper: the eye
          learned "steps mean a job" from the other three, and this one read as a
          note rather than as work waiting to be done. The Post button is here
          for the same reason — dimmed and unclickable, exactly like the ones
          whose gate is unmet, so the operator sees the CONTROL they will use and
          learns why it is not ready. */}
      <AccordionContent className="h-auto! px-2 pt-0 pb-4">
        <div className="flex flex-col gap-3">
          {isAutoCrossPost && (
            <Alert variant="info">
              <AlertDescription className="text-xs">
                Otomatis tayang lewat cross-post dari Instagram — jadwal cukup sampai Instagram.
              </AlertDescription>
            </Alert>
          )}
          <div className="bg-muted/60 rounded-2xl p-4">
            <Stepper
              orientation="vertical"
              value={1}
              indicators={{ completed: <CheckIcon className="size-3.5" />, failed: <TriangleAlertIcon className="size-3.5" /> }}
            >
              <StepperNav className="w-full">
                {kindsFor(platform).map((kind, index) => {
                  const isLast = index === kindsFor(platform).length - 1
                  return (
                  <StepperItem
                    key={kind}
                    step={index + 1}
                    /* The ReUI stepper's own two overrides, verbatim: the
                       primitive lays a vertical stepper's items out in a COLUMN,
                       and `flex-row!` puts the Post button beside the step
                       instead of under it. `not-last:flex-1` is already on the
                       primitive — it is repeated here only because `cn` merges
                       rather than dedupes, and dropping it costs nothing.
                       Missing both, the steps of a two-stage platform (Threads,
                       Facebook) rendered crushed together with no room for the
                       connector (reported 2026-09-26). */
                    className="group-data-[orientation=vertical]/stepper-nav:flex-row! relative items-start not-last:flex-1"
                  >
                    {/* ReUI's spacing is `pb-12 last:pb-0` — the bottom padding
                        is what the connector spans. `last:pb-0` reads
                        `&:last-child`, and the trigger is NOT the last child
                        here: the Post button and the separator come after it. So
                        the padding never dropped away, and the last step of every
                        row ended in it — a one-stage platform (Shopee) showed a
                        lone Posting step with blank space under it, and the
                        two-stage ones showed the same gap below their Comment
                        (reported 2026-09-26).

                        `isLast` decides it in code, which is the same answer
                        `last:` was reaching for, and it cannot be defeated by a
                        sibling added later. The VALUE it applies is `STAGE_GAP`,
                        shared with the other two steppers here. */}
                    <StepperTrigger
                      className={cn(
                        'min-w-0 flex-1 items-start gap-2.5',
                        !isLast && STAGE_GAP,
                      )}
                    >
                      <StepperIndicator>{index + 1}</StepperIndicator>
                      <div className="mt-0.5 flex flex-col gap-2 text-left">
                        <StepperTitle className="text-base leading-none">{STAGE_TITLES[kind]}</StepperTitle>
                        <StepperDescription className="text-xs">
                          {isAutoCrossPost && kind === 'main' ? 'Auto dari IG' : blockedStepSubtitleFor()}
                        </StepperDescription>
                      </div>
                    </StepperTrigger>
                    {/* When covered by IG auto cross-post, hide the primary Post dropdown so
                        operators are never tempted to double-schedule; keep subtle manual URL logging. */}
                    {isAutoCrossPost ? (
                      kind === 'main' && canEdit && hasAccount ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => onManual(`no-row:${contentId ?? ''}:${platform}`, 'main')}
                          className="text-muted-foreground"
                        >
                          Lapor manual
                        </Button>
                      ) : null
                    ) : (
                      <PostMenu
                        busy={busy}
                        autoReasonCode={SOURCE_UNSUPPORTED}
                        autoDisabled
                        manualDisabled
                        triggerDisabled
                        onManual={() => onManual(`no-row:${contentId ?? ''}:${platform}`, 'main')}
                        disabledReason={blockedFor(noNameYet, hasAccount === true)}
                      />
                    )}
                    {/* The connector, like every other row's — without it a
                        two-step platform reads as two unrelated lines. */}
                    {!isLast && (
                      <StepperSeparator className="bg-border absolute inset-y-0 top-7 left-3 -order-1 m-0 -translate-x-1/2 group-data-[orientation=vertical]/stepper-nav:h-[calc(100%-2rem)]" />
                    )}
                  </StepperItem>
                  )
                })}
              </StepperNav>
            </Stepper>
          </div>
        </div>
      </AccordionContent>
    </AccordionItem>
  )
}

/** The brand mark in its tile — shared by every row so they cannot drift apart. */
function PlatformIconTile({ platform, logo }: { platform: string; logo: string | null }) {
  return (
    <IconTile variant="outline" size="sm" className="shrink-0 overflow-hidden">
      {logo ? (
        // Fills the whole tile rather than sitting inside it as a 16px glyph:
        // the brand mark IS the tile's content here, so any empty margin reads
        // as a shrunken logo.
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={logo}
          alt=""
          className={cn(
            'size-full object-contain',
            LOGO_DARK_CLASS[logoInvertsOnDark(platform) ? 'invert' : 'plain'],
          )}
        />
      ) : (
        <Share2Icon className="text-muted-foreground size-4" />
      )}
    </IconTile>
  )
}

function PlatformAccordionRow({
  row,
  busy,
  canEdit,
  captionReady,
  commentReady,
  crossPostedFromInstagram,
  tiktokCartStatus,
  onAutoPost,
  onManual,
  onOpenFailureDetail,
  onCancelSchedule,
}: {
  row: PublicationRowView
  busy: boolean
  canEdit: boolean
  /** The posting stage's own gate — the caption it would go out with. */
  captionReady: boolean
  /** The comment stage's gate — it additionally needs a word of its own. */
  commentReady: boolean
  /** True when Instagram auto cross-post covers this platform for this identity. */
  crossPostedFromInstagram?: boolean
  /** Cart readiness of the Content's active TikTok account. */
  tiktokCartStatus?: TikTokCartReadinessStatus | null
  onAutoPost: (rowId: string, kind?: StageKind) => void
  onManual: (rowId: string, kind: StageKind) => void
  onOpenFailureDetail?: (row: PublicationRowView, stage: StageRecord) => void
  onCancelSchedule?: (queueId: string, kind?: StageKind) => void
}) {
  const logo = platformLogo(row.platform)
  const hasSchedule = row.stages.some(stage => (stage.kind === 'main' || stage.kind === 'comment') && stage.status === 'progress' && stage.scheduledAt)
  const isMobileUnknown =
    row.overall.tone === 'unknown' &&
    row.stages.some((stage) => stage.status === 'unknown' && stage.providerId === 'mobile-mcp')
  const badge = hasSchedule
    ? { label: 'Terjadwal', variant: 'info-light' as const }
    : isMobileUnknown
      ? { label: 'Perlu cek HP', variant: 'warning-light' as const }
      : badgeFor(row.overall.tone)
  const isUntouched = !hasSchedule && !isMobileUnknown && row.overall.tone === 'idle'
  const showAutoFromIgHeader = crossPostedFromInstagram === true && isUntouched
  return (
    <AccordionItem
      value={row.id}
      data-platform={row.platform}
      className="bg-card border-border dark:bg-muted/70 rounded-3xl border px-2 **:data-[slot=accordion-content]:p-0! **:data-[slot=accordion-content]:[&_a]:no-underline!"
    >
      <AccordionTrigger className="items-center px-1 py-3 font-semibold hover:no-underline">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <PlatformIconTile platform={row.platform} logo={logo} />
          <span className="min-w-0 truncate capitalize">{row.platform}</span>
          {/* The Akun this platform would post through used to be named here.
              The Content is locked to ONE handle, shown once in the Account
              field above, so this repeated it — and wherever the row's stored
              account carried a different spelling than the handle, the panel
              contradicted itself (reported 2026-09-26). */}
          {/* The completion badge, beside the platform name. For a finished
              target this is `success-light` — the same variant ReUI ships
              as @reui/c-badge-15 — with the label straight from the stage
              model, so it can never disagree with the stepper below. */}
          {/* The collapsed four-state badge (Waiting / In progress / Failed /
              Completed). The server's nine labels stay for the stepper body —
              the badge answers "does this need looking at?", the body answers
              "where exactly". */}
          {showAutoFromIgHeader ? (
            <Badge variant="info-light" size="sm">Auto dari IG</Badge>
          ) : (
            <>
              <Badge variant={badge.variant} size="sm">{badge.label}</Badge>
              {crossPostedFromInstagram && (
                <Badge variant="info-light" size="sm">Auto dari IG</Badge>
              )}
            </>
          )}
          {row.platform === 'tiktok' && (
            <TikTokCartStatusBadge status={tiktokCartStatus} />
          )}
        </div>
      </AccordionTrigger>
      <AccordionContent className="h-auto! px-2 pt-0 pb-4">
        {/* No indent: the body used to be flush text under the trigger,
            which needed `pl-11` to clear the platform icon. Now that the
            stepper brings its own box, that indent only pushed the box
            away from the card's left edge. */}
        <PlatformBody
          row={row}
          busy={busy}
          canEdit={canEdit}
          captionReady={captionReady}
          commentReady={commentReady}
          crossPostedFromInstagram={crossPostedFromInstagram}
          tiktokCartStatus={row.platform === 'tiktok' ? tiktokCartStatus : null}
          onAutoPost={onAutoPost}
          onManual={onManual}
          onOpenFailureDetail={onOpenFailureDetail}
          onCancelSchedule={onCancelSchedule}
        />
      </AccordionContent>
    </AccordionItem>
  )
}

function PlatformBody({
  row,
  busy,
  canEdit,
  captionReady,
  commentReady,
  crossPostedFromInstagram,
  tiktokCartStatus,
  onAutoPost,
  onManual,
  onOpenFailureDetail,
  onCancelSchedule,
}: {
  row: PublicationRowView
  busy: boolean
  canEdit: boolean
  /** The posting stage's own gate — the caption it would go out with. */
  captionReady: boolean
  /** The comment stage's gate — it additionally needs a word of its own. */
  commentReady: boolean
  crossPostedFromInstagram?: boolean
  tiktokCartStatus?: TikTokCartReadinessStatus | null
  onAutoPost: (rowId: string, kind?: StageKind) => void
  onManual: (rowId: string, kind: StageKind) => void
  onOpenFailureDetail?: (row: PublicationRowView, stage: StageRecord) => void
  onCancelSchedule?: (queueId: string, kind?: StageKind) => void
}) {
  // Filter by applicable platform steps; historical comment/cart rows stay in
  // storage without creating a new action on Threads or Shopee.
  const bykind = new Map(row.stages.map((s) => [s.kind, s]))
  const kinds = stagesForPlatform(row.platform).filter((kind) => bykind.has(kind))
  const firstUnfinished = kinds.findIndex((k) => bykind.get(k)?.status !== 'completed')
  const activeStep = firstUnfinished === -1 ? kinds.length : firstUnfinished + 1
  const mainStage = bykind.get('main')
  const mainCompleted = mainStage?.status === 'completed'
  const isCrossPostAutoPending =
    crossPostedFromInstagram === true &&
    (mainStage === undefined || mainStage.status === 'pending')

  // The body's only action gate. There used to be a `canEditThisRow` override
  // here, but no caller ever passed it, so the fallback was the only behaviour
  // it had — one flag says the same thing.
  const showActions = canEdit
  // The engine dispatches only the main post (`autoSupportsStage`), so its one
  // Auto button rides the SAME gate the manual Posting step uses. Asking
  // `stageBlockedReason` rather than re-deriving the condition is the point: a
  // second copy of this rule is how Auto came to post a caption whose comment
  // was never written, the hole the manual gate was closed for (2026-09-27).
  const materialReady =
    stageBlockedReason('main', {
      captionReady,
      commentReady,
      mainCompleted,
      isTwoStage: kinds.length > 1 || row.platform === 'threads',
    }) === null
  // The caption has to exist before anything goes out: an empty post publishes
  // successfully and says nothing, and the operator only finds out at the
  // platform. `materialReady` carries that check down from the draft editor.
  const autoDisabled = busy || !canEdit || !materialReady || !row.auto.ready || row.overall.tone === 'done'

  return (
    <div className="flex flex-col gap-3">
      {isCrossPostAutoPending && (
        <Alert variant="info">
          <AlertDescription className="text-xs">
            Otomatis tayang lewat cross-post dari Instagram — jadwal cukup sampai Instagram.
          </AlertDescription>
        </Alert>
      )}
      {/* The stepper sits in its own box — c-card-13's muted panel, the element
          that carries "Included Credit" there. Header-less by request: the
          platform name and its status already sit above this, in the accordion
          trigger, so repeating them here would show the same thing twice.

          The step layout is c-stepper-13's. Its `Stepper` root class is NOT
          copied: that one centres and spreads the demo with gap-10, and the
          `StepperPanel` it pairs with has no counterpart here. What matters is
          the item/trigger set below — including `relative`, which the primitive
          does not set, and which the separator's `absolute` needs to attach to
          its own step instead of some distant ancestor. */}
      <div className="bg-muted/60 rounded-2xl p-4">
        <Stepper
          orientation="vertical"
          value={activeStep}
          indicators={{
            completed: <CheckIcon className="size-3.5" />,
            loading: <LoaderCircleIcon className="size-3.5 animate-spin" />,
          }}
        >
          {/* `w-full` is load-bearing, not decoration. StepperNav is
              `inline-flex` and the primitive only makes it full-width for the
              HORIZONTAL orientation, so vertically it shrinks to its content —
              measured at 349px inside a 632px box. The steps then stretch to
              that shrunken width and the action button stops well short of the
              right edge. Widening the nav lets the items stretch, which is what
              puts the button at the far right of the box. */}
          <StepperNav className="w-full">
            {kinds.map((kind, index) => {
              const stage = bykind.get(kind)
              const state = stepState(stage, index === kinds.length - 1)
              const { completed, failed, isLast } = state
              const loading = state.loading && !(stage?.status === 'progress' && stage.scheduledAt)
              /**
               * Why this step's Post button is inert, or null when it is usable.
               *
               * The rules and their wording live in `stageBlockedReason`
               * (lib/publication-stages.ts) rather than here, so the two steps
               * cannot drift apart and so the wording is reachable by the test
               * run. What this branch adds is only what is true HERE: whether
               * the row owes a comment step at all, which comes from the
               * row's own stages rather than from the platform's name.
               */
              const blockedReason = stageBlockedReason(kind, {
                captionReady,
                commentReady,
                mainCompleted,
                isTwoStage: kinds.length > 1 || row.platform === 'threads',
              })
              const stageAutoSupported = autoSupportsStage(kind, row.auto.supportedStages)
              const isMobileMcpScheduled =
                stage !== undefined &&
                (stage.kind === 'main' || stage.kind === 'comment') &&
                stage.status === 'progress' &&
                stage.providerId === 'mobile-mcp' &&
                Boolean(stage.scheduledAt)
              const isMobileMcpUnknown =
                stage !== undefined &&
                stage.status === 'unknown' &&
                stage.providerId === 'mobile-mcp'
              const stageAutoDisabled =
                kind === 'main'
                  ? autoDisabled || !stageAutoSupported
                  : busy ||
                    !canEdit ||
                    blockedReason !== null ||
                    !row.auto.ready ||
                    !stageAutoSupported ||
                    !mainCompleted ||
                    row.overall.tone === 'done'
              return (
                <StepperItem
                  key={kind}
                  step={index + 1}
                  completed={completed}
                  loading={loading}
                  failed={failed}
                  // The row direction overrides the primitive's own
                  // `group-data-[orientation=vertical]/stepper-nav:flex-col`
                  // with the SAME variant prefix — a plain `flex-row` would lose
                  // to it, because the two selectors have equal specificity and
                  // the stylesheet emits the primitive's rule last. `cn` cannot
                  // merge across variants either, so both classes survive to the
                  // CSS. The `!` is what actually decides this; removing it
                  // silently stacks the button under the step again.
                  className="group-data-[orientation=vertical]/stepper-nav:flex-row! relative items-start not-last:flex-1"
                >
                  {/* The bottom padding is driven by `isLast`, NOT by `last:`.
                      `last:pb-0` reads as the natural way to drop the trailing
                      gap on the final step, but it depends on the trigger being
                      its item's LAST child — and the Post button now follows it,
                      so the trigger never matches `last:` again and every step
                      keeps `pb-12`. That is 48px of dead grey under the final
                      step (both here and on Shopee, whose only step is also its
                      last). `isLast` is what we already computed; use it. */}
                  <StepperTrigger
                    className={cn(
                      'min-w-0 flex-1 items-start gap-2.5',
                      !isLast && STAGE_GAP,
                    )}
                  >
                    {/* A failed step shows `!` instead of its number, and the
                        primitive paints the circle red from `data-state`.
                        The number is what a step that still HAS a next action
                        should show; a failed one has an action too — retry —
                        so the glyph states the state, not the position. */}
                    <StepperIndicator className="data-[state=completed]:bg-success data-[state=completed]:text-white">
                      {failed ? <TriangleAlertIcon className="size-3.5" /> : index + 1}
                    </StepperIndicator>
                    {/* `cn` uses twMerge, so the size given here REPLACES the
                        primitive's own `text-sm` rather than fighting it — no
                        `!` needed, unlike the flex-row override on StepperItem.

                        `leading-none` has to be repeated AFTER the size, and
                        that is not redundancy: tailwind-merge treats `text-base`
                        and `leading-none` as conflicting on the same element
                        (Tailwind v4's font-size utilities also set a line-height),
                        so the primitive's `leading-none` is dropped and the line
                        box grows to 24px. Verified both ways — `"text-sm
                        leading-none font-medium text-base"` merges to
                        `"font-medium text-base"`, while putting `leading-none`
                        last survives. */}
                    <div className="mt-0.5 flex flex-col gap-2 text-left">
                      <StepperTitle className="text-base leading-none">{STAGE_TITLES[kind]}</StepperTitle>
                      {/* A failed step states its reason HERE, in the error
                          colour — this subtitle is now the only place the
                          message appears (the duplicate paragraph below the box
                          was removed 2026-09-17). */}
                      <StepperDescription
                        className={cn(
                          'text-xs',
                          (failed || stage?.status === 'unknown') && 'text-destructive',
                        )}
                      >
                        {isCrossPostAutoPending && kind === 'main' ? 'Auto dari IG' : stageSubtitle(stage)}
                      </StepperDescription>
                    </div>
                  </StepperTrigger>
                  <div className="flex max-w-full flex-wrap items-center justify-end gap-1.5">
                    {canEdit && isMobileMcpScheduled && stage && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => onAutoPost(row.id, stage.kind)}
                          >
                            Ubah Jadwal
                          </Button>
                          {onCancelSchedule && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => onCancelSchedule(row.id, stage.kind)}
                            >
                              Batalkan
                            </Button>
                          )}
                        </>
                      )}
                    {stage &&
                      (stage.status === 'failed' || stage.status === 'unknown') &&
                      onOpenFailureDetail &&
                      (stage.failureScreenshotKey ||
                        stage.providerId === 'mobile-mcp' ||
                        stage.failureMessage) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onOpenFailureDetail(row, stage)}
                        >
                          {stage.failureScreenshotKey ? 'Lihat screenshot' : 'Detail error'}
                        </Button>
                      )}
                  {completed && stage?.resultUrl ? (
                    <Button asChild size="sm" variant="outline">
                      {/* `no-underline` is needed here, not decoration: the
                          anchor is underlined by the browser's default <a>
                          styling, and the Button slot only shapes it — its
                          `variant="link"` underline lives in the variant, so an
                          outline Button never removes the browser's own. */}
                      <a
                        href={stage.resultUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="no-underline hover:no-underline"
                      >
                        Open
                        <ExternalLinkIcon aria-hidden="true" />
                      </a>
                    </Button>
                  ) : isCrossPostAutoPending ? (
                    kind === 'main' && showActions && row.accountArchived !== true ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => onManual(row.id, kind)}
                        className="text-muted-foreground"
                      >
                        Lapor manual
                      </Button>
                    ) : null
                  ) : showActions && !isMobileMcpScheduled && !isMobileMcpUnknown && (
                    /* Disabled only when the Akun is ARCHIVED — retired, so
                       nothing may go out through it.

                       Deliberately NOT `!row.auto.ready`: that flag also
                       covers "Shopee cannot be posted by the engine" and
                       "the account was never linked", and for BOTH of
                       those Manual is the only way to record the result
                       (see ADR-0022 — Shopee is uploaded by hand on a
                       phone). Disabling on `ready` would remove the one
                       path those platforms have.

                       A row with NO account at all never reaches here: it
                       has no queue row, so it renders as `NoQueueRow`.

                       `materialReady` gates the TRIGGER, not only the menu
                       items: the gate has to stop the click that OPENS the
                       menu, or a dead dropdown opens over an otherwise
                       disabled-looking form. */
                    <PostMenu
                      busy={busy}
                      triggerDisabled={row.accountArchived === true || blockedReason !== null}
                      autoReasonCode={
                        stageAutoSupported ? row.auto.reasonCode : COMMENT_AUTO_PENDING
                      }
                      autoDisabled={stageAutoDisabled}
                      manualDisabled={busy || blockedReason !== null}
                      onAuto={() => onAutoPost(row.id, kind)}
                      onManual={() => onManual(row.id, kind)}
                      disabledReason={blockedReason}
                    />
                  )}
                  </div>
                  {/* The connector between this step's circle and the next.
                      `bg-border` rather than the primitive's `bg-muted`: the
                      stepper sits in a `bg-muted/60` box, so a `bg-muted` line
                      on a `bg-muted/60` ground is very nearly the same colour —
                      measured, the line was invisible and the steps read as
                      unrelated. `border` is the token that contrasts with both
                      surfaces. It turns green with the step, and red when the
                      step failed, so the path shows where the run broke. */}
                  {!isLast && (
                    <StepperSeparator className="bg-border group-data-[state=completed]/step:bg-success group-data-[state=failed]/step:bg-destructive absolute inset-y-0 top-7 left-3 -order-1 m-0 -translate-x-1/2 group-data-[orientation=vertical]/stepper-nav:h-[calc(100%-2rem)]" />
                  )}
                </StepperItem>
              )
            })}
          </StepperNav>
        </Stepper>
        {row.platform === 'tiktok' && tiktokCartStatus === 'not_ready' && (
          <p className="text-muted-foreground border-border/60 mt-3 border-t pt-2.5 text-xs">
            {TIKTOK_UPLOAD_ONLY_HINT}
          </p>
        )}
      </div>

      {/* The per-step result links used to render here as underlined URLs.
          Removed 2026-09-16 by request: the Open button beside each step opens
          the same URL in one click, so the links read the same thing twice.

          The failure paragraphs that sat here are gone too (2026-09-17): each
          step already prints its own `failureMessage` as its subtitle, so the
          block below the box said the same sentence a second time — and, worse,
          it was an ALWAYS-MOUNTED wrapper. Empty, it still counted as a flex
          child of the `gap-3` column, adding 12px of dead space under every
          target row that TikTok and the finished rows did not have. The
          subtitle now carries the error colour instead (see PlatformBody).

          One consequence, deliberate: a completed stage WITHOUT a URL keeps its
          Post menu (its only path to the Perbaiki dialog), and with these links
          gone nothing else renders for it in the body besides the stepper. */}

      {/* The failure reason used to sit here as its own paragraph. Removed by
          request — `auto.reasonCode` now drives the badge inside the dropdown, so
          the connection-related reasons would have said the same thing twice.
          Only the prose `auto.reason` goes unread now; the server still computes
          both, and `reasonCode` is the one this UI depends on. */}
    </div>
  )
}

/**
 * The engine-link badge, sat at the right edge of the Auto item.
 *
 * Sized `sm` so it reads as an annotation on the action, not as a second action.
 */
function ConnectionBadge({ reasonCode }: { reasonCode: string }) {
  const { label, variant } = connectionBadge(reasonCode)
  return (
    <Badge variant={variant} size="sm">
      {label}
    </Badge>
  )
}

/**
 * The `Post` dropdown: an Auto item that names why it cannot run, and a Manual
 * one that always can.
 *
 * Shared by the target rows and the TikTok source row, which is the point — the
 * source row's menu was a hand-built copy of the target one when it was added
 * (2026-09-25), and two copies of a four-hunk JSX shape drift the moment any
 * part of it is restyled.
 *
 * `autoDisabled` is separate from `autoReasonCode` because the two say
 * different things: the code names the CAUSE, the flag marks the item unusable
 * for it. The source row passes both (the engine has no TikTok path at all);
 * a target row passes the flag only while its account is still unlinked.
 */
function PostMenu({
  busy,
  triggerDisabled = false,
  autoReasonCode,
  autoDisabled = false,
  manualDisabled = false,
  onAuto,
  onManual,
  disabledReason,
}: {
  busy: boolean
  /** Extra gate on the trigger itself (archived Akun, empty copy). */
  triggerDisabled?: boolean
  autoReasonCode: string
  autoDisabled?: boolean
  manualDisabled?: boolean
  /** Omitted where the engine cannot post to this platform at all. */
  onAuto?: () => void
  onManual: () => void
  /** Why the whole menu is inert, when it is; null means there is nothing to say. */
  disabledReason?: string | null
}) {
  // The tooltip exists ONLY to name a gate. With no reason there is nothing to
  // say, and Radix still opens on hover for a `null` child — so an enabled
  // button grew an empty black box on hover that read as "click me, then find
  // nothing" (reported 2026-09-27). The three parts move together for that
  // reason: the TooltipTrigger is what makes the trigger hoverable, so the
  // span below stays a plain span when there is nothing to explain.
  const menu = (
    /* The Tooltip wraps the DropdownMenu, NOT the other way round.

       `DropdownMenuTrigger asChild` forwards its props to a SINGLE child, and
       a `TooltipTrigger` in that position makes the span the forwarded element:
       the click then lands on the tooltip's own trigger, the menu never opens,
       and the button just sits there (reported 2026-09-26). content-table-view
       has the working shape — trigger straight onto the Button.

       So the tooltip is hoisted here and attached to the same Button, and only
       the MENU is a child. One child, one trigger, no forwarding chain. */
    <span className="inline-flex">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {/* `hover:border-ring` + `hover:bg-accent/40`, not the bare
              `outline` hover. This button sits on the stepper's
              `bg-muted/60` box, and `outline`'s `hover:bg-muted` /
              `aria-expanded:bg-muted` resolve to `oklch(0.97)` — a near-
              white flash that swallowed the step while the menu was open
              (reported 2026-09-27). A translucent accent tints whatever
              is behind it, so the box shows through instead of being
              covered, and the border still says "hovering". */}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="bg-background/40 hover:border-ring hover:bg-accent/40 aria-expanded:bg-accent/40"
            disabled={busy || triggerDisabled}
          >
            Post
            <ChevronDownIcon aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        {/* The primitive's `w-(--radix-dropdown-menu-trigger-width)` is too
            narrow for a label plus a badge, so the width is freed and a
            floor is set instead — measured at ~148px for icon + "Auto" +
            the 72px connection badge, so 208px left the comment step's
            single "Manual" sitting in ~110px of empty space. The floor is
            kept rather than dropped so both steps' menus stay the same
            width as each other; letting each size purely to its content
            would make the one-item menu (90px) visibly narrower than the
            two-item one beside it. */}
        <DropdownMenuContent align="end" className="w-auto min-w-40">
          <DropdownMenuGroup>
            {/* The Auto item renders on EVERY step, by request (2026-09-23) —
                including Comment, where it is disabled with the "Not
                connected" badge instead of being absent. The disable gate
                is not the render gate: showing the future action greyed out
                states what is coming, while hiding it left people hunting
                for a button that never appeared. */}
            <DropdownMenuItem
              disabled={autoDisabled || !onAuto}
              onSelect={() => onAuto?.()}
            >
              <SendIcon aria-hidden="true" />
              <span className="flex-1">Auto</span>
              <ConnectionBadge reasonCode={autoReasonCode} />
            </DropdownMenuItem>
            <DropdownMenuItem disabled={manualDisabled} onSelect={() => onManual()}>
              <PenLineIcon aria-hidden="true" />
              Manual
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )

  if (disabledReason == null) return menu
  return (
    <Tooltip>
      <TooltipTrigger asChild>{menu}</TooltipTrigger>
      <TooltipContent>{disabledReason}</TooltipContent>
    </Tooltip>
  )
}
