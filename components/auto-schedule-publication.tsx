'use client'

import { useEffect, useRef, useState } from 'react'
import {
  CheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  LoaderCircleIcon,
  Share2Icon,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Badge } from '@/components/reui/badge'
import { IconTile } from '@/components/reui/icon-tile'
import { Button } from '@/components/ui/button'
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import {
  Stepper,
  StepperContent,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperNav,
  StepperSeparator,
  StepperTitle,
  StepperTrigger,
} from '@/components/reui/stepper'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useCurrentUser } from '@/hooks/use-current-user'
import { AUTO_SCHEDULE_API } from '@/lib/api-paths'
import { cn } from '@/lib/utils'
import { logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'
import { CommentComposer } from './comment-composer'
import type { CommentBlock } from '@/db/schema'
import { formatWibDate, formatWib, toDatetimeLocalValue } from '@/lib/wib-time'
import { seedCommentBlocks, type PublicationView } from '@/lib/publication-draft'
import type { StageKind, StageRecord } from '@/lib/publication-stages'

/**
 * The shared publication panel: one caption, one comment, then one accordion
 * row per target platform.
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
  stages: StageRecord[]
  overall: { label: string; tone: 'idle' | 'working' | 'partial' | 'done' | 'failed' | 'unknown' | 'legacy' }
  auto: {
    ready: boolean
    supportedStages: 'none' | 'main' | 'main_and_comment'
    reasonCode: string
    reason: string
  }
}


/**
 * Status colour, as a ReUI badge variant.
 *
 * These follow the tone the stage model already computes, so the badge can never
 * disagree with the stepper underneath it.
 */
const TONE_BADGE: Record<string, 'success-light' | 'info-light' | 'warning-light' | 'destructive-light' | 'primary-light' | 'secondary'> = {
  done: 'success-light',
  working: 'info-light',
  partial: 'primary-light',
  failed: 'destructive-light',
  unknown: 'warning-light',
  legacy: 'warning-light',
  idle: 'secondary',
}

const TONE_ICON: Record<string, LucideIcon> = {
  done: CircleCheckIcon,
  working: LoaderCircleIcon,
  partial: ClockIcon,
  failed: CircleAlertIcon,
  unknown: CircleAlertIcon,
  legacy: CircleAlertIcon,
  idle: ClockIcon,
}

/**
 * How long the operator must pause before the draft is saved.
 *
 * Long enough that typing a sentence is one request, short enough that a change
 * is not lost when the tab is closed a moment later.
 */
const AUTOSAVE_DELAY_MS = 800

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
  main: 'Postingan utama',
  comment: 'Komentar sendiri',
  cart: 'Keranjang produk',
}

function stageSubtitle(stage: StageRecord | undefined, kind: StageKind): string {
  if (!stage) return 'Belum ada data'
  if (stage.status === 'completed') {
    const when =
      stage.timePrecision === 'date' ? formatWibDate(stage.resultAt) : formatWib(stage.resultAt)
    return `${stage.method === 'manual' ? 'Dicatat manual' : 'Otomatis'} · ${when}`
  }
  if (stage.status === 'failed') return stage.failureMessage ?? 'Gagal'
  if (stage.status === 'unknown') return 'Perlu diperiksa'
  if (stage.status === 'submitting' || stage.status === 'progress') return 'Sedang diproses'
  if (stage.status === 'legacy_unverified') return 'Data lama belum ditinjau'
  if (stage.status === 'not_applicable') return 'Tidak berlaku'
  return kind === 'cart' ? 'Menunggu konfirmasi' : 'Menunggu'
}

function stepState(stage: StageRecord | undefined, isLast: boolean) {
  return {
    completed: stage?.status === 'completed',
    loading: stage?.status === 'submitting' || stage?.status === 'progress',
    isLast,
  }
}

export function AutoSchedulePublication({
  contentId,
  publication,
  rows,
  busy,
  canEdit,
  onSaveDraft,
  onAutoPost,
  onManual,
  onUnlocked,
}: {
  contentId: string
  publication: PublicationView | null
  rows: PublicationRowView[]
  busy: boolean
  canEdit: boolean
  onSaveDraft: (input: {
    caption: string
    commentText: string
    commentBlocks: CommentBlock[]
    expectedRevision: number
  }) => Promise<void>
  onAutoPost: (rowId: string) => void
  onManual: (rowId: string, kind: StageKind) => void
  onUnlocked: () => Promise<void>
}) {
  const [caption, setCaption] = useState(publication?.caption ?? '')
  const [commentText, setCommentText] = useState(publication?.commentText ?? '')
  const [blocks, setBlocks] = useState<CommentBlock[]>(
    seedCommentBlocks(publication?.commentBlocks, publication?.commentText),
  )
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  const locked = Boolean(publication?.lockedAt)
  const revision = publication?.revision ?? 1

  // Unlocking is admin-only in the API too; this only decides whether to offer it.
  const { user } = useCurrentUser()
  const isAdmin = user?.role === 'admin'
  const [confirmUnlock, setConfirmUnlock] = useState(false)
  const [unlocking, setUnlocking] = useState(false)

  /**
   * Save without a button: a short pause after the last keystroke.
   *
   * The timer is cleared on every change, so a burst of typing is one request,
   * not one per character. It is skipped entirely while locked or read-only,
   * because there is nothing worth sending and the API would refuse it anyway.
   */
  const savedRef = useRef<string>('')
  // The parent rebuilds this callback on every render, so keeping it in a ref
  // stops the effect below from restarting — which would push the save back
  // indefinitely whenever anything else re-rendered the panel.
  const saveRef = useRef(onSaveDraft)
  // Written in an effect, not during render: assigning a ref while rendering
  // breaks under concurrent rendering and offscreen pre-rendering.
  useEffect(() => {
    saveRef.current = onSaveDraft
  }, [onSaveDraft])

  useEffect(() => {
    if (!dirty) return
    if (locked || !canEdit) return

    const fingerprint = JSON.stringify({ caption, commentText, blocks, revision })
    if (fingerprint === savedRef.current) return

    const timer = setTimeout(() => {
      savedRef.current = fingerprint
      setSaving(true)
      void saveRef.current({
        caption,
        commentText,
        commentBlocks: blocks,
        expectedRevision: revision,
      })
        .then(() => setDirty(false))
        .finally(() => setSaving(false))
    }, AUTOSAVE_DELAY_MS)

    return () => clearTimeout(timer)
    // `revision` is included so a save after a refetch still carries the number
    // the server last sent, rather than one the lock check has moved past.
  }, [dirty, caption, commentText, blocks, revision, locked, canEdit])

  // Reset when another Content is chosen: without this the editor would keep
  // showing the previous Content's copy as if it were this one's.
  useEffect(() => {
    setCaption(publication?.caption ?? '')
    setCommentText(publication?.commentText ?? '')
    setBlocks(seedCommentBlocks(publication?.commentBlocks, publication?.commentText))
    setDirty(false)
  }, [contentId, publication?.caption, publication?.commentText, publication?.commentBlocks])

  const links = publication?.links ?? []

  const runUnlock = async () => {
    setUnlocking(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/publications/${contentId}/unlock`, {
        method: 'POST',
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal membuka kunci materi')
        return
      }
      toast.success('Kunci dibuka — materi bisa disunting lagi')
      await onUnlocked()
    } catch {
      toast.error('Gagal membuka kunci materi')
    } finally {
      setUnlocking(false)
      setConfirmUnlock(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {locked && (
        // Without this the editors simply look broken: they are disabled with no
        // stated reason.
        <p className="text-sm text-muted-foreground" role="status">
          Materi dikunci karena sudah dipublikasikan — semua platform memakai versi ini.
          {isAdmin ? ' Admin dapat membuka kunci untuk memperbaiki kesalahan.' : ''}
        </p>
      )}

      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="pub-caption">Caption</FieldLabel>
          <FieldContent>
            <Textarea
              id="pub-caption"
              value={caption}
              disabled={locked || !canEdit}
              aria-label="Caption bersama"
              onChange={(e) => {
                setCaption(e.target.value)
                setDirty(true)
              }}
              className="min-h-20 text-sm"
            />
            <FieldDescription>
              Satu caption dipakai semua platform. Tidak ada link affiliate yang disisipkan otomatis.
            </FieldDescription>
          </FieldContent>
        </Field>

        <Field>
          <FieldLabel>Komentar</FieldLabel>
          <FieldContent>
            <CommentComposer
              blocks={blocks}
              links={links}
              disabled={locked || !canEdit}
              onChange={(next) => {
                setBlocks(next)
                setDirty(true)
              }}
            />
            <FieldDescription>
              Ketik bebas di dalam kotak. Link affiliate muncul sebagai chip bergembok dan tidak
              bisa dihapus — isinya selalu mengikuti registry produk.
            </FieldDescription>
          </FieldContent>
        </Field>

        {/* Saving is automatic, so the only thing left to show is that it is
            happening — a button would invite a click that changes nothing. */}
        {canEdit && saving && !locked && (
          <p className="text-xs text-muted-foreground" role="status">
            Menyimpan...
          </p>
        )}

        {locked && isAdmin && (
          <Button size="sm" variant="outline" onClick={() => setConfirmUnlock(true)} disabled={unlocking}>
            {unlocking ? 'Membuka...' : 'Buka Kunci'}
          </Button>
        )}
      </FieldGroup>

      <Separator />

      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">Status Platform</h3>
        <Accordion type="single" collapsible className="w-full space-y-3 border-0">
          {rows.map((row) => {
            const logo = platformLogo(row.platform)
            const StatusIcon = TONE_ICON[row.overall.tone] ?? ClockIcon
            return (
              <AccordionItem
                key={row.id}
                value={row.id}
                className="bg-card border-border rounded-lg border px-2 **:data-[slot=accordion-content]:p-0!"
              >
                <AccordionTrigger className="items-center px-1 py-3 font-semibold hover:no-underline">
                  <div className="flex min-w-0 items-center gap-3">
                    <IconTile variant="outline" size="sm" className="shrink-0 overflow-hidden">
                      {logo ? (
                        // Fills the whole tile rather than sitting inside it as a
                        // 16px glyph: the brand mark IS the tile's content here,
                        // so any empty margin reads as a shrunken logo.
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={logo}
                          alt=""
                          className={cn(
                            'size-full object-contain',
                            LOGO_DARK_CLASS[logoInvertsOnDark(row.platform) ? 'invert' : 'plain'],
                          )}
                        />
                      ) : (
                        <Share2Icon className="text-muted-foreground size-4" />
                      )}
                    </IconTile>
                    <span className="min-w-0 truncate capitalize">{row.platform}</span>
                    {row.accountUsername && (
                      <span className="min-w-0 truncate text-xs font-normal text-muted-foreground">
                        @{row.accountUsername}
                      </span>
                    )}
                    <Badge variant={TONE_BADGE[row.overall.tone] ?? 'secondary'} size="sm">
                      <StatusIcon className="size-3" />
                      {row.overall.label}
                    </Badge>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="px-2 pt-0 pb-4">
                  <div className="pl-11">
                    <PlatformBody
                      row={row}
                      busy={busy}
                      canEdit={canEdit}
                      onAutoPost={onAutoPost}
                      onManual={onManual}
                    />
                  </div>
                </AccordionContent>
              </AccordionItem>
            )
          })}
        </Accordion>
      </div>

      <AlertDialog open={confirmUnlock} onOpenChange={setConfirmUnlock}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Buka kunci materi?</AlertDialogTitle>
            <AlertDialogDescription>
              Materi ini sudah dipakai untuk publikasi. Setelah dibuka, caption dan komentar bisa
              diubah lagi — tetapi apa yang sudah tayang tidak akan mengikuti perubahan baru.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={unlocking}>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => void runUnlock()} disabled={unlocking}>
              {unlocking ? 'Membuka...' : 'Buka Kunci'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function PlatformBody({
  row,
  busy,
  canEdit,
  onAutoPost,
  onManual,
}: {
  row: PublicationRowView
  busy: boolean
  canEdit: boolean
  onAutoPost: (rowId: string) => void
  onManual: (rowId: string, kind: StageKind) => void
}) {
  const kinds = row.platform === 'shopee' ? (['cart', 'main'] as StageKind[]) : (['main', 'comment'] as StageKind[])
  const bykind = new Map(row.stages.map((s) => [s.kind, s]))
  const firstUnfinished = kinds.findIndex((k) => bykind.get(k)?.status !== 'completed')
  const activeStep = firstUnfinished === -1 ? kinds.length : firstUnfinished + 1

  const autoDisabled = busy || !canEdit || !row.auto.ready || row.overall.tone === 'done'
  const autoUnavailable = !row.auto.ready

  return (
    <div className="flex flex-col gap-3">
      <Stepper
        orientation="vertical"
        value={activeStep}
        indicators={{
          completed: <CheckIcon className="size-3.5" />,
          loading: <LoaderCircleIcon className="size-3.5 animate-spin" />,
        }}
      >
        <StepperNav>
          {kinds.map((kind, index) => {
            const stage = bykind.get(kind)
            const { completed, loading, isLast } = stepState(stage, index === kinds.length - 1)
            return (
              <StepperItem key={kind} step={index + 1} completed={completed} loading={loading} className="items-start">
                <StepperTrigger className="items-start gap-2.5 pb-8 last:pb-0">
                  <StepperIndicator className="data-[state=completed]:bg-success data-[state=completed]:text-white">
                    {index + 1}
                  </StepperIndicator>
                  <div className="mt-0.5 text-left">
                    <StepperTitle>{STAGE_TITLES[kind]}</StepperTitle>
                    <StepperDescription>{stageSubtitle(stage, kind)}</StepperDescription>
                  </div>
                </StepperTrigger>
                {!isLast && (
                  <StepperSeparator className="group-data-[state=completed]/step:bg-success absolute inset-y-0 top-7 left-3 -order-1 m-0 -translate-x-1/2 group-data-[orientation=vertical]/stepper-nav:h-[calc(100%-2rem)]" />
                )}
              </StepperItem>
            )
          })}
        </StepperNav>
      </Stepper>

      <div className="flex flex-col gap-1 text-sm">
        {kinds.map((kind) => {
          const stage = bykind.get(kind)
          if (!stage?.resultUrl) return null
          return (
            <a
              key={kind}
              href={stage.resultUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 truncate text-primary underline"
            >
              {STAGE_TITLES[kind]}: {stage.resultUrl}
            </a>
          )
        })}
        {kinds.map((kind) => {
          const stage = bykind.get(kind)
          if (stage?.status !== 'failed' || !stage.failureMessage) return null
          return (
            <p key={`err-${kind}`} className="text-destructive">
              {STAGE_TITLES[kind]}: {stage.failureMessage}
            </p>
          )
        })}
      </div>

      {!row.auto.ready && (
        <p className="text-sm text-muted-foreground" role="status">
          {row.auto.reason}
        </p>
      )}

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={autoDisabled}
            onClick={() => onAutoPost(row.id)}
            className={autoUnavailable ? 'bg-destructive text-white' : 'bg-success text-success-foreground'}
          >
            Start Auto Post
          </Button>
          {kinds
            .filter((kind) => kind !== 'cart')
            .map((kind) => (
              <Button
                key={`manual-${kind}`}
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => onManual(row.id, kind)}
              >
                {kind === 'main' ? 'Manual Post' : 'Catat Komentar'}
              </Button>
            ))}
        </div>
      )}
    </div>
  )
}

/** Exposed for the panel to build the manual dialog's default time. */
export function defaultManualTime(): string {
  return toDatetimeLocalValue(new Date().toISOString())
}
