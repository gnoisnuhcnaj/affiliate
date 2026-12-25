'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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
import { useMorphingDialog } from '@/components/core/morphing-dialog'
import { WorkspacePanes } from './workspace-shell'
import { WorkspaceContent } from './workspace-content'
import { WorkspaceList } from './workspace-list'
import { WorkspaceOverview } from './workspace-overview'
import { WorkspaceTabs, useWorkspaceTab, type WorkspaceTab } from './workspace-tabs'
import { ContentEditPanel } from './content-edit-panel'
import { AutoScheduleManualDialog, type ManualTarget } from './auto-schedule-manual-dialog'
import { TiktokBackfillDialog } from './tiktok-backfill-dialog'
import { TikTokCartDialog } from './tiktok-cart-dialog'
import { BufferRecoveryDialog } from './buffer-recovery-dialog'
import { AutoPostScheduleDialog, type ScheduleTarget } from './auto-post-schedule-dialog'
import { MobileFailureDetailDialog, type FailureDetailTarget } from './mobile-failure-detail-dialog'
import { MOBILE_FAILURE_SYNC_EVENT } from './mobile-upload-failure-notifications'
import { AutoScheduleDraftFields, AutoSchedulePlatformRows } from './auto-schedule-publication'
import type { PublicationRowView } from './auto-schedule-publication'
import type { PublicationView } from '@/lib/publication-draft'
import type { CommentBlock } from '@/db/schema'
import type { ContentForCarousel } from './content-carousel-modal'
import type { PublicationDetailView, SaveOutcome, SourceUpload } from './auto-schedule-types'
import { collectIssueContentIds } from '@/lib/mobile-upload-alert-types'
import type { StageKind } from '@/lib/publication-stages'
import { applyCrossPostPrefsToRows, type WorkspaceRow } from '@/lib/workspace-rows'
import { mergeTagSuggestions } from '@/lib/tags'
import { hasWrittenText } from '@/lib/comment-blocks'
import {
  WORKSPACE_API,
  AUTO_SCHEDULE_API,
  AUTO_SCHEDULE_ALL_API,
  AUTO_SCHEDULE_CANCEL_API,
  AUTO_SCHEDULE_PUBLICATIONS_API,
  AUTO_SCHEDULE_APPROVE_API,
  AUTO_SCHEDULE_REFRESH_API,
  AUTO_SCHEDULE_RESOLVE_UNKNOWN_API,
  AUTO_SCHEDULE_SMART_RESCHEDULE_API,
} from '@/lib/api-paths'
import { formatWibStamp } from '@/lib/wib-time'

/**
 * The Workspace (ADR-0028): three panes, one selected Content.
 *
 * It owns the selection, the library payload, and the tab — all three must
 * survive switching Content, and all three are useless outside this box.
 *
 * Data comes from `GET /api/workspace`, which returns the WHOLE library with a
 * chip state per platform, shaped by the same pure module the list renders from.
 * The shared publication draft is fetched per Content, on selection, not with
 * the list: creating drafts for fifty Contents so one can be read is work in the
 * wrong place.
 */

interface WorkspaceResponse {
  contents: WorkspaceRow[]
  /** Row progress + availability, keyed into the list by row id. */
  rows: PublicationRowView[]
  /** The TikTok source publication per contentId. Absent = never out on TikTok. */
  sourceUploads: Record<string, SourceUpload>
  /**
   * Which platforms have an Akun carrying each Content's chosen handle.
   *
   * Also in the row's own `chips`, but the panel needs the raw map: a chip is a
   * collapsed state, and the right-hand rows have to distinguish "has an Akun"
   * from "no name chosen yet" — two different fixes that one chip cannot show.
   */
  platformAccounts: Record<string, Record<string, boolean>>
  crossPostPrefs?: Record<string, { instagramToFacebook: boolean; instagramToThreads: boolean }>
  automateToolConfigured: boolean
  canEdit: boolean
}

/**
 * The products a Shopee main record must attest are in the cart.
 *
 * Only a Shopee MAIN record carries the cart (ADR-0026); every other platform
 * and stage has no cart to confirm, so the dialog gets `undefined` and hides
 * the section.
 */
function shopeeCartProducts(
  platform: string,
  kind: StageKind,
  publication: PublicationView | null,
): Array<{ id: string; name: string; brand: string }> | undefined {
  if (platform !== 'shopee' || kind !== 'main') return undefined
  return (publication?.links ?? [])
    .filter((l) => !l.missing && l.productId)
    .map((l) => ({ id: l.productId as string, name: l.productName, brand: l.brand }))
}

export function Workspace({
  initialContentId,
  requestedContent,
  initialRows,
  initialRowViews,
  initialSourceUploads,
  canEdit,
  canManage = false,
  onClose,
  onContentChange,
  morphLayoutId,
}: {
  initialContentId: string
  /** External selection trigger (e.g. failure toast) while Workspace is already open. */
  requestedContent?: { contentId: string; nonce: number; tab?: WorkspaceTab } | null
  /** Rows already fetched by the page, so the first paint needs no round trip. */
  initialRows?: WorkspaceRow[]
  /** Queue rows with stage progress, also from the page. */
  initialRowViews?: PublicationRowView[]
  /** TikTok source per contentId, also from the page. */
  initialSourceUploads?: Record<string, SourceUpload>
  canEdit: boolean
  canManage?: boolean
  onClose: () => void
  /** Keeps `?item=` in step with the selection. */
  onContentChange?: (contentId: string) => void
  /** Shared-layout id, handed to the card so IT morphs. */
  morphLayoutId?: string
}) {
  const router = useRouter()
  /**
   * The dialog's own open state.
   *
   * Closing goes through it first so the morph can play BACK to the thumbnail:
   * clearing the parent's selection immediately — which is what `onClose` does —
   * unmounts this whole subtree, and an unmounted element has nothing left to
   * animate. The Workspace vanished instead of shrinking, which is the abrupt
   * close the operator reported.
   *
   * It also drives the shell's chrome fade (`closing` below), so Escape and an
   * outside click — which close the dialog DIRECTLY, never through `close` —
   * get the same fade as the back control.
   */
  const { isOpen, setIsOpen } = useMorphingDialog()

  /**
   * Whatever closed the dialog, the parent has to hear about it — once.
   *
   * Escape and an outside click never pass through `close`, and without this the
   * parent's selection would stay set. The grid mounts a dialog only for the
   * SELECTED card, so the next click on a different card would find the host
   * still pointing at the old one and open nothing at all.
   *
   * `hasOpened` keeps the mount frame out of it: the dialog starts closed, so
   * `isOpen` is false for one render before the open effect runs, and the parent
   * must not be told to close before the thing ever opened.
   */
  const hasOpened = useRef(false)
  useEffect(() => {
    if (isOpen) {
      hasOpened.current = true
      return
    }
    if (!hasOpened.current) return
    // Long enough for the spring to land; short enough not to feel stuck.
    const timer = window.setTimeout(onClose, 350)
    return () => window.clearTimeout(timer)
  }, [isOpen, onClose])

  /** The back control: the notification above is the effect's job. */
  const close = useCallback(() => setIsOpen(false), [setIsOpen])

  const [rows, setRows] = useState<WorkspaceRow[]>(initialRows ?? [])
  const [selectedId, setSelectedId] = useState(initialContentId)
  const [tab, setTab] = useWorkspaceTab()
  const [publication, setPublication] = useState<PublicationDetailView | null>(null)
  const [allRows, setAllRows] = useState<PublicationRowView[]>(initialRowViews ?? [])
  const [sourceUploads, setSourceUploads] = useState<Record<string, SourceUpload>>(initialSourceUploads ?? {})
  /**
   * Per Content, which platforms have an Akun carrying its chosen handle.
   *
   * Kept beside `rows` rather than read off the chips: the panel has to tell
   * "has an Akun" from "no name chosen yet", and a collapsed chip cannot carry
   * both (2026-09-26).
   */
  const [platformAccounts, setPlatformAccounts] = useState<Record<string, Record<string, boolean>>>({})
  const [busy, setBusy] = useState(false)
  const [manualTarget, setManualTarget] = useState<ManualTarget | null>(null)
  const [recoveryQueueId, setRecoveryQueueId] = useState<string | null>(null)
  const [scheduleTarget, setScheduleTarget] = useState<ScheduleTarget | null>(null)
  const [failureDetailTarget, setFailureDetailTarget] = useState<FailureDetailTarget | null>(null)
  const [cancelScheduleTarget, setCancelScheduleTarget] = useState<{ queueId: string; kind?: StageKind } | null>(null)
  /**
   * The Content whose TikTok publication is being filled in.
   *
   * Held as an ID, not the row: the dialog reads the Content's code off the
   * row it looks up, so a refetch that replaces `rows` cannot leave the dialog
   * holding a stale copy.
   */
  const [backfillTarget, setBackfillTarget] = useState<string | null>(null)
  /** Which Content's TikTok cart is being recorded — see `cartEntry`. */
  const [cartTarget, setCartTarget] = useState<string | null>(null)

  /**
   * The handle the operator picked but has NOT saved yet.
   *
   * Deliberately separate from the saved one (2026-09-26): the Account field
   * locks on save, so a pick that went straight to the server would commit an
   * identity nobody confirmed and leave no way back from a misclick.
   */
  const [accountDraft, setAccountDraft] = useState<string | null>(null)
  /** True while that pick is being written. */
  const [accountSaving, setAccountSaving] = useState(false)
  const [crossPostPrefs, setCrossPostPrefs] = useState<
    Record<string, { instagramToFacebook: boolean; instagramToThreads: boolean }>
  >({})
  const [crossPostLoaded, setCrossPostLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/accounts/cross-post', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            prefs?: Record<string, { instagramToFacebook: boolean; instagramToThreads: boolean }>
          } | null,
        ) => {
          if (!cancelled && data?.prefs && typeof data.prefs === 'object') {
            setCrossPostPrefs(data.prefs)
            setCrossPostLoaded(true)
          }
        },
      )
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const displayRows = useMemo(
    () => (crossPostLoaded ? applyCrossPostPrefsToRows(rows, crossPostPrefs) : rows),
    [rows, crossPostPrefs, crossPostLoaded],
  )

  const selected = useMemo(
    () => displayRows.find((r) => r.contentId === selectedId) ?? null,
    [displayRows, selectedId],
  )
  const selectedIdentityKey = selected?.accountUsername?.trim().replace(/^@+/, '').toLowerCase() ?? ''
  const selectedCrossPost = selectedIdentityKey ? (crossPostPrefs[selectedIdentityKey] ?? null) : null

  // The rows that belong to the SELECTED Content, and its TikTok source.
  const rowViews = useMemo(() => {
    const ids = new Set(selected?.rows.map((r) => r.id) ?? [])
    return allRows.filter((r) => ids.has(r.id))
  }, [allRows, selected])

  const issueContentIds = useMemo(() => {
    const contentByRowId = new Map<string, string>()
    for (const item of rows) {
      for (const q of item.rows) {
        contentByRowId.set(q.id, item.contentId)
      }
    }
    return collectIssueContentIds(allRows, contentByRowId)
  }, [rows, allRows])

  const sourceUpload = sourceUploads[selectedId]

  /**
   * Which platform a row-less button stands for.
   *
   * The panel renders a platform with an Unggahan but no queue row as a
   * stepper of its own, and that stepper's Post button has no row id to hand
   * on. Keyed by a stable stand-in so the handler can still tell WHICH platform
   * was pressed — without it, "no row" and "no idea which platform" look the
   * same and the click is dropped (2026-09-27).
   */
  const noRowPlatforms = useMemo(() => {
    const map = new Map<string, string>()
    if (!selected) return map
    for (const chip of selected.chips) {
      if (!rowViews.some((r) => r.platform === chip.platform)) {
        map.set(`no-row:${selected.contentId}:${chip.platform}`, chip.platform)
      }
    }
    return map
  }, [selected, rowViews])

  /**
   * Is there anything to actually post?
   *
   * The Post buttons stay disabled while this is false (request 2026-09-24).
   * A caption is required for the post; the comment stage additionally needs
   * a WORD of its own, because a comment made only of affiliate chips adds no
   * text under the post. `hasWrittenText` ignores link blocks and whitespace,
   * so chips alone do not pass.
   *
   * Derived from the SAVED draft, not the editor's live state: the server
   * posts what was saved, so the gate must read the same thing the server will.
   * Unsaved typing does not enable the button.
   *
   * These are TWO flags, and one used to be (2026-09-26): a Content whose
   * caption is written but whose comment is not had its POSTING button hidden
   * too, on the grounds that "there is not enough material" — while the thing
   * the posting stage needed was right there. Each stage now reads its own.
   */
  const captionReady = useMemo(
    () => (publication?.caption.trim().length ?? 0) > 0,
    [publication],
  )
  const commentReady = useMemo(
    () => (publication ? hasWrittenText(publication.commentBlocks) : false),
    [publication],
  )

  // The backlog form's target, looked up on every render so it always names the
  // Content's CURRENT code. The cart list rides along from the row's products
  // (already on the library payload) so the dialog needs no fetch of its own.
  const backfillEntry = useMemo(() => {
    if (!backfillTarget) return null
    const row = rows.find((r) => r.contentId === backfillTarget)
    return {
      contentId: backfillTarget,
      contentCode: row?.contentCode ?? null,
      // The dialog records the publication AGAINST this handle rather than
      // asking which Akun to use (2026-09-26) — same identity the Account
      // field above already chose, so the two can no longer disagree.
      accountUsername: row?.accountUsername ?? null,
      products: (row?.products ?? []).map((p) => ({ id: p.id, name: p.productName })),
    }
  }, [backfillTarget, rows])

  /**
   * What the cart recorder edits: the Unggahan to PATCH, and its products
   * with the tick state each already has (request 2026-09-30).
   *
   * Read off `sourceUploads` rather than the library row, because the TICKS
   * live on the publication — the Content's featured products are the pool the
   * cart is drawn from, but which of them are in it is a fact about the
   * Unggahan, and the two are edited by different surfaces.
   */
  const cartEntry = useMemo(() => {
    if (!cartTarget) return null
    const source = sourceUploads[cartTarget]
    if (!source) return null
    return {
      contentId: cartTarget,
      unggahanId: source.id,
      products: source.products,
    }
  }, [cartTarget, sourceUploads])

  const loadList = useCallback(async () => {
    try {
      const res = await fetch(WORKSPACE_API)
      if (!res.ok) return
      const data = (await res.json()) as WorkspaceResponse
      setRows(data.contents ?? [])
      setAllRows(data.rows ?? [])
      setSourceUploads(data.sourceUploads ?? {})
      setPlatformAccounts(data.platformAccounts ?? {})
      if (data.crossPostPrefs && typeof data.crossPostPrefs === 'object') {
        setCrossPostPrefs(data.crossPostPrefs)
        setCrossPostLoaded(true)
      }
    } catch {
      // The list keeps whatever it had; a failed refresh must not empty it.
    }
  }, [])

  // The list is fetched only when the page did not already hand one over. The
  // page's payload is the SAME assembly the endpoint returns, so a refetch
  // would produce identical data.
  useEffect(() => {
    if (!initialRows) void loadList()
  }, [initialRows, loadList])

  useEffect(() => {
    const onFailureSync = () => {
      void loadList()
    }
    window.addEventListener(MOBILE_FAILURE_SYNC_EVENT, onFailureSync)
    return () => window.removeEventListener(MOBILE_FAILURE_SYNC_EVENT, onFailureSync)
  }, [loadList])

  const lastRequestedNonceRef = useRef(0)
  useEffect(() => {
    if (!requestedContent || requestedContent.nonce === lastRequestedNonceRef.current) return
    lastRequestedNonceRef.current = requestedContent.nonce
    setSelectedId((current) =>
      current === requestedContent.contentId ? current : requestedContent.contentId,
    )
    setTab(requestedContent.tab ?? 'auto-schedule')
    setAccountDraft(null)
    setManualTarget(null)
    setRecoveryQueueId(null)
    setScheduleTarget(null)
    setFailureDetailTarget(null)
    setCancelScheduleTarget(null)
    setBackfillTarget(null)
    setCartTarget(null)
    void loadList()
  }, [requestedContent, loadList, setTab])

  const detailAbortRef = useRef<AbortController | null>(null)
  const detailSeqRef = useRef(0)

  /**
   * Only the shared DRAFT needs a request per Content. Row progress and the
   * TikTok source arrive with the list, because they are per Content too but
   * cheap to send together — asking for them again on every selection would be
   * a round trip for data the client already holds.
   *
   * The route returns the view ITSELF (not a wrapper), and 404s for a Content
   * that does not exist — both read as "no draft yet" here, which is what the
   * editors render as an empty form.
   */
  const loadDetail = useCallback(async (contentId: string) => {
    detailAbortRef.current?.abort()
    const controller = new AbortController()
    detailAbortRef.current = controller
    const seq = ++detailSeqRef.current
    try {
      const res = await fetch(`${AUTO_SCHEDULE_PUBLICATIONS_API}/${contentId}`, {
        signal: controller.signal,
      })
      if (seq !== detailSeqRef.current || controller.signal.aborted) return
      if (!res.ok) {
        setPublication(null)
        return
      }
      const data = (await res.json()) as PublicationDetailView
      if (seq !== detailSeqRef.current || controller.signal.aborted) return
      setPublication(data)
    } catch {
      // Aborted or transient network failure: leave the current draft intact.
    } finally {
      if (detailAbortRef.current === controller) {
        detailAbortRef.current = null
      }
    }
  }, [])

  /**
   * Commit the handle this Content posts as, on every platform (2026-09-26).
   *
   * The queue is rebuilt from the same name, so it is refreshed here too —
   * otherwise the panel would light up platforms the backend still refuses to
   * schedule, and the operator would see rows that cannot be posted.
   *
   * The draft is cleared only on success. A failed save leaves the pick in the
   * field so it can be retried, rather than snapping back to the old name and
   * making it look like the pick never happened.
   */
  const saveAccountUsername = useCallback(async () => {
    if (!selectedId || accountDraft === null) return
    setAccountSaving(true)
    try {
      const res = await fetch(`/api/contents/${selectedId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accountUsername: accountDraft }),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan akun konten')
        return
      }
      await fetch(AUTO_SCHEDULE_REFRESH_API, { method: 'POST' })
      await Promise.all([loadList(), loadDetail(selectedId)])
      setAccountDraft(null)
    } catch {
      toast.error('Gagal menyimpan akun konten')
    } finally {
      setAccountSaving(false)
    }
  }, [selectedId, accountDraft, loadList, loadDetail])

  useEffect(() => {
    void loadDetail(selectedId)
    return () => {
      detailAbortRef.current?.abort()
    }
  }, [selectedId, loadDetail])

  const select = (contentId: string) => {
    setSelectedId(contentId)
    // Drop an unsaved handle pick on the way out. Carrying it would show the
    // NEXT Content a name the operator picked for the PREVIOUS one — and with
    // the picker's local state, the Simpan button would sit there offering to
    // save somebody else's account onto this Content (2026-09-26).
    setAccountDraft(null)
    onContentChange?.(contentId)
  }

  const saveDraft = useCallback(
    async (input: {
      caption: string
      commentText: string
      commentBlocks: CommentBlock[]
      expectedRevision: number
    }): Promise<SaveOutcome> => {
      setBusy(true)
      try {
        const res = await fetch(`${AUTO_SCHEDULE_PUBLICATIONS_API}/${selectedId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        })
        const data = (await res.json().catch(() => null)) as PublicationDetailView | { error?: string } | null
        if (res.ok && data && 'revision' in data) {
          setPublication(data)
          return 'saved'
        }
        if (res.status === 409) return 'conflict'
        toast.error((data && 'error' in data && data.error) || 'Gagal menyimpan materi')
        return 'failed'
      } finally {
        setBusy(false)
      }
    },
    [selectedId],
  )

  const autoPost = useCallback(
    (rowId: string, kind: StageKind = 'main') => {
      setScheduleTarget({ queueId: rowId, kind, expectedRevision: publication?.revision })
    },
    [publication?.revision],
  )

  const autoSource = useCallback(async () => {
    if (!selectedId) return
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/ensure-row`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contentId: selectedId, platform: 'tiktok' }),
      })
      const data = (await res.json().catch(() => null)) as { queueId?: string; error?: string } | null
      if (!res.ok || !data?.queueId) {
        toast.error(data?.error ?? 'Gagal menyiapkan penjadwalan TikTok')
        return
      }
      await loadList()
      setScheduleTarget({ queueId: data.queueId, expectedRevision: publication?.revision })
    } catch {
      toast.error('Gagal menyiapkan penjadwalan TikTok')
    } finally {
      setBusy(false)
    }
  }, [selectedId, publication, loadList])

  const scheduleAllPlatforms = useCallback(async () => {
    if (!selectedId) return
    if (!publication?.caption.trim()) {
      toast.error('Simpan caption terlebih dahulu sebelum menjadwalkan semua platform')
      return
    }
    setBusy(true)
    try {
      const res = await fetch(AUTO_SCHEDULE_ALL_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contentId: selectedId,
          expectedRevision: publication?.revision,
        }),
      })
      const data = (await res.json().catch(() => null)) as {
        blockStartAt?: string
        deviceName?: string
        scheduled?: Array<{ platform: string; scheduledAt: string }>
        error?: string
      } | null
      if (!res.ok || !data?.scheduled?.length) {
        toast.error(data?.error ?? 'Gagal menjadwalkan semua platform')
        return
      }
      const platforms = data.scheduled.map((item) => item.platform).join(', ')
      const startStamp = data.blockStartAt ? formatWibStamp(data.blockStartAt) : ''
      toast.success(
        `Terjadwal ${data.scheduled.length} platform (${platforms}) di ${data.deviceName ?? 'HP'} mulai ${startStamp} WIB`,
      )
      await Promise.all([loadDetail(selectedId), loadList()])
    } catch {
      toast.error('Gagal menjadwalkan semua platform')
    } finally {
      setBusy(false)
    }
  }, [selectedId, publication, loadDetail, loadList])

  const smartRescheduleStage = useCallback(
    async (queueId: string, kind?: StageKind) => {
      setBusy(true)
      try {
        const res = await fetch(AUTO_SCHEDULE_SMART_RESCHEDULE_API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            queueId,
            ...(kind === 'comment' ? { kind: 'comment' } : {}),
            expectedRevision: publication?.revision,
          }),
        })
        const data = (await res.json().catch(() => null)) as {
          scheduledAt?: string
          deviceName?: string | null
          error?: string
        } | null
        if (!res.ok || !data?.scheduledAt) {
          toast.error(data?.error ?? 'Gagal menjadwalkan ulang otomatis')
          return
        }
        toast.success(
          `Dijadwalkan ulang ke ${formatWibStamp(data.scheduledAt)} WIB${data.deviceName ? ` (${data.deviceName})` : ''}`,
        )
        await Promise.all([loadDetail(selectedId), loadList()])
      } catch {
        toast.error('Gagal menjadwalkan ulang otomatis')
      } finally {
        setBusy(false)
      }
    },
    [publication, selectedId, loadDetail, loadList],
  )

  const confirmCancelSchedule = useCallback(async () => {
    if (!cancelScheduleTarget) return
    const target = cancelScheduleTarget
    setCancelScheduleTarget(null)
    setBusy(true)
    try {
      const res = await fetch(AUTO_SCHEDULE_CANCEL_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          queueId: target.queueId,
          ...(target.kind === 'comment' ? { kind: 'comment' } : {}),
        }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal membatalkan jadwal upload HP')
        return
      }
      toast.success(
        target.kind === 'comment' ? 'Jadwal komentar HP dibatalkan.' : 'Jadwal upload HP dibatalkan.',
      )
      await Promise.all([loadDetail(selectedId), loadList()])
    } catch {
      toast.error('Gagal membatalkan jadwal upload HP')
    } finally {
      setBusy(false)
    }
  }, [cancelScheduleTarget, selectedId, loadDetail, loadList])

  const resolveUnknownStage = useCallback(
    async (input: {
      queueId: string
      stageKind?: StageKind
      resolution: 'published' | 'reset'
      publishedUrl?: string
    }): Promise<boolean> => {
      setBusy(true)
      try {
        const res = await fetch(AUTO_SCHEDULE_RESOLVE_UNKNOWN_API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            targetKind: 'stage',
            id: input.queueId,
            ...(input.stageKind === 'comment' ? { stageKind: 'comment' } : {}),
            resolution: input.resolution,
            ...(input.publishedUrl ? { publishedUrl: input.publishedUrl } : {}),
          }),
        })
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        if (!res.ok) {
          toast.error(data?.error ?? 'Gagal menyelesaikan status Perlu Cek HP')
          return false
        }
        toast.success(
          input.resolution === 'published'
            ? 'Unggahan dikonfirmasi sudah tayang dan link tersimpan.'
            : 'Status direset ke Menunggu — aman untuk dijadwalkan ulang.',
        )
        await Promise.all([loadDetail(selectedId), loadList()])
        return true
      } catch {
        toast.error('Gagal menyelesaikan status Perlu Cek HP')
        return false
      } finally {
        setBusy(false)
      }
    },
    [selectedId, loadDetail, loadList],
  )

  /**
   * Recording a stage the operator did by hand.
   *
   * The dialog is REUSED from the queue page rather than copied: it already
   * takes its whole target through props, so nothing about it was specific to
   * that page. What this callback adds is the lookup from a row id to the
   * platform the dialog needs for its title and its per-product cart list.
   *
   * The cart list comes from `publication.links` (the same links the draft
   * editor shows), filtered to products that HAVE an affiliate link — a link
   * missing from the registry is the missing-link problem, not a cart problem,
   * and asking the operator to tick a product they cannot even link would
   * conflate the two.
   */
  const manual = useCallback(
    async (rowId: string, kind: StageKind) => {
      const row = rowViews.find((r) => r.id === rowId)
      if (!row) {
        // A platform with an Unggahan but no queue row has no id to pass on,
        // and `buildQueue` will not grow one: the platform is already published,
        // so there is nothing left to schedule. The row a hand-made stage needs
        // is created here instead, on demand — without it the click simply found
        // nothing and the button did nothing (2026-09-27).
        const platform = noRowPlatforms.get(rowId)
        if (!platform) return
        const res = await fetch(`${AUTO_SCHEDULE_API}/ensure-row`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ contentId: selectedId, platform }),
        })
        const data = (await res.json().catch(() => null)) as { queueId?: string; error?: string } | null
        if (!res.ok || !data?.queueId) {
          toast.error(data?.error ?? 'Gagal menyiapkan pencatatan')
          return
        }
        await loadList()
        setManualTarget({
          rowId: data.queueId,
          platform,
          kind,
          resultUrl: null,
          resultAt: null,
          products: shopeeCartProducts(platform, kind, publication),
        })
        return
      }
      const stage = row.stages.find((st) => st.kind === kind)
      setManualTarget({
        rowId,
        platform: row.platform,
        kind,
        resultUrl: stage?.resultUrl ?? null,
        resultAt: stage?.resultAt ?? null,
        products: shopeeCartProducts(row.platform, kind, publication),
      })
    },
    [rowViews, publication, noRowPlatforms, selectedId, loadList],
  )

  const sync = useCallback(async () => {
    const uncertain = rowViews.find((row) => 'providerId' in row && row.providerId === 'buffer' && row.stages.some((stage) => stage.kind === 'main' && (stage.status === 'unknown' || stage.status === 'submitting') && !stage.externalId))
    if (uncertain) { setRecoveryQueueId(uncertain.id); return }
    setBusy(true)
    try {
      await fetch(AUTO_SCHEDULE_APPROVE_API, { method: 'PATCH' })
      await loadDetail(selectedId)
      await loadList()
      router.refresh()
    } finally {
      setBusy(false)
    }
  }, [rowViews, selectedId, loadDetail, loadList, router])

  // Every tag in use across the library, so the Edit tab's picker suggests
  // them (2026-10-07). Memoized on `rows` so unrelated Workspace renders do
  // not recompute and reallocate a fresh array every time.
  const tagSuggestions = useMemo(
    () => mergeTagSuggestions(rows.map((r) => ({ tags: r.photo.tags }))),
    [rows],
  )

  /**
   * The Edit tab's subject, shaped from the selected row.
   *
   * `useMemo` is load-bearing, not tidiness: `ContentEditPanel` re-seeds its
   * draft from this prop in an effect keyed on it, so a NEW object every render
   * would reset the operator's unsaved choices on any parent re-render.
   *
   * Every field the panel reads has to be carried through, and three were not
   * (2026-09-21): `creationMethod` was missing entirely, `products` was a
   * hardcoded `[]`, and `uploadedAt` was `''`. The panel therefore opened with
   * an empty product table, a blank Date Register and "Belum diisi" for the
   * method — on a Content whose stored row had all three. It looked like saving
   * had discarded them; the PATCH was fine all along, only the re-seed was
   * wrong.
   */
  const selectedContent: ContentForCarousel | null = useMemo(
    () =>
      selected
        ? {
            id: selected.contentId,
            filename: selected.mediaFilenames[0] ?? '',
            jenis: selected.jenis,
            judul: null,
            contentCode: selected.contentCode,
            videoFilename: selected.jenis === 'reel' ? selected.mediaFilenames[0] : null,
            // The cover is `filename`; the rest are the carousel's slides 2..N.
            slideFilenames: selected.mediaFilenames.slice(1),
            // `extraFilenames` is what CarouselBody's slide strip actually reads
            // — it is the product-owned slots list, not the gallery's slide list.
            // Without it the strip never appears and a carousel's other slides
            // are unreachable in the Workspace.
            extraFilenames: selected.mediaFilenames.slice(1),
            // The Edit tab replaces the whole list through PATCH productIds, so
            // it needs EVERY product, not just the primary.
            products: selected.products.map((p) => ({
              productId: p.id || null,
              productName: p.productName,
              brand: p.brand,
              shopeeLink: p.shopeeLink,
              tiktokLink: p.tiktokLink,
              affiliateLink: p.shopeeLink,
            })),
            productName: selected.primaryProductName,
            brand: selected.primaryBrand,
            picName: selected.picName ?? '',
            creationMethod: selected.photo.creationMethod ?? null,
            creatorId: selected.photo.creatorId ?? null,
            creatorName: selected.photo.creatorName ?? null,
            // The Edit tab's tag picker seeds from this (2026-10-07). It has to
            // ride the memo, not a fresh read: the memo's identity is what the
            // panel keys its re-seed on, so a value that changed without the
            // memo changing would leave stale badges, and one read outside the
            // memo would rebuild the object every render and wipe unsaved picks.
            tags: selected.photo.tags ?? [],
            tagIds: selected.photo.tagIds ?? [],
            tagDetails: selected.photo.tagDetails ?? [],
            // Date Register reads this. It was hardcoded to '' — the panel then
            // rendered nothing where the registration date belongs.
            uploadedAt: selected.photo.uploadedAt,
          }
        : null,
    [selected],
  )

  return (
    <>
      <WorkspacePanes
        onClose={close}
        // Safe to read directly: the shell only exists while the dialog is open
        // (MorphingDialogContainer renders its children only then), so a false
        // `isOpen` here always means an exit is in flight — never a cold mount.
        closing={!isOpen}
        list={
          <WorkspaceList
            rows={displayRows}
            selectedId={selectedId}
            onSelect={select}
            issueContentIds={issueContentIds}
          />
        }
        content={
          selectedContent ? (
            <WorkspaceContent
              content={selectedContent}
              morphLayoutId={morphLayoutId}
              onCardClick={close}
            />
          ) : null
        }
        detail={
        <WorkspaceTabs
          value={tab}
          onValueChange={setTab}
          overview={() =>
            selected ? (
              <WorkspaceOverview
                key={selectedId}
                row={selected}
                rowViews={rowViews}
                sourceUpload={sourceUpload}
                // A draft still loading, or left over from the previous
                // selection, must not be read as "caption empty".
                publication={publication?.contentId === selectedId ? publication : null}
                onOpenTab={setTab}
              />
            ) : null
          }
          autoSchedule={() => (
            <div className="flex min-w-0 flex-col gap-4">
              {/* No explanatory paragraph above the rows (removed 2026-09-22 by
                  request). It tried to name one cause for "no queue rows", but
                  the causes are several and it could not tell them apart — it
                  said "tidak ada Akun" even when the Akun existed and was
                  merely archived, which sends the operator to register a new
                  account instead of reactivating the one they have.
                  Each row now speaks for itself: a platform with no queue row
                  renders its own reason inside its own box. */}
              <AutoScheduleDraftFields
                contentId={selectedId}
                publication={publication}
                canEdit={canEdit}
                /* Keyed on the Content so an unsaved handle pick is dropped by
                   React remounting the picker, rather than by an effect that
                   sets state during render. The alternative — a useEffect keyed
                   on `value` — reads fine and works, but it is a setState in an
                   effect for what `key` already does, and the repo's lint rule
                   is right to object (2026-09-26). */
                key={selectedId}
                accountUsername={selected?.accountUsername ?? null}
                accountSaving={accountSaving}
                deviceSlot={selected?.deviceSlot ?? null}
                onAccountChange={setAccountDraft}
                onAccountSave={() => void saveAccountUsername()}
                onSaveDraft={saveDraft}
              />
              <AutoSchedulePlatformRows
                rows={rowViews}
                sourceUpload={sourceUpload}
                publishedUploads={selected?.publishedUploads}
                // The stand-in key a row-less step's Post button reports itself
                // with is `no-row:<contentId>:<platform>` (see
                // `noRowPlatforms`). Without this prop the panel built the key
                // from `undefined` — "no-row::threads" — the handler's lookup
                // missed, and the click silently did nothing on every platform
                // that has no queue row (reported 2026-09-27).
                contentId={selectedId}
                // The same map the left-hand chips read, so a platform cannot be
                // `Waiting` on one side and `No Account` on the other.
                platformAccounts={platformAccounts[selectedId] ?? selected?.platformAccounts ?? {}}
                // The SAVED handle only. An unsaved pick must not move the platform rows
                // out of 'Pilih akun dulu' — the operator has not committed an
                // identity yet, and every badge below answers for the saved one
                // (reported 2026-09-26).
                identityChosen={(selected?.accountUsername ?? null) !== null}
                deviceSlot={selected?.deviceSlot ?? null}
                crossPostSetting={selectedCrossPost}
                tiktokCartStatus={publication?.tiktokCartStatus ?? selected?.tiktokCartStatus ?? null}
                busy={busy}
                canEdit={canEdit}
                captionReady={captionReady}
                commentReady={commentReady}
                materialReady={captionReady && commentReady}
                onAutoPost={autoPost}
                onAutoSource={() => void autoSource()}
                onManual={manual}
                // The source row's Post → Manual opens the SAME dialog the
                // "Isi TikTok" mark in the left list opens, so a Content can be
                // reported from either side and the recording is one code path.
                onManualSource={() => setBackfillTarget(selectedId)}
                onEditCart={() => setCartTarget(selectedId)}
                onOpenFailureDetail={(row, stage) => {
                  const slot = row.deviceSlot ?? selected?.deviceSlot ?? null
                  setFailureDetailTarget({
                    queueId: row.id,
                    contentCode: selected?.contentCode ?? null,
                    platform: row.platform,
                    accountUsername: row.accountUsername ?? selected?.accountUsername ?? null,
                    deviceName: slot?.deviceName ?? null,
                    deviceSlotNumber: slot?.slotNumber ?? stage.deviceSlotNumber ?? null,
                    stage,
                  })
                }}
                onScheduleAllPlatforms={() => void scheduleAllPlatforms()}
                onCancelSchedule={(queueId, kind) => setCancelScheduleTarget({ queueId, kind })}
              />
              <Button
                type="button"
                variant="link"
                size="sm"
                onClick={() => void sync()}
                disabled={busy}
                className="self-start"
              >
                Periksa status
              </Button>
            </div>
          )}
          edit={() =>
            selectedContent ? (
              <ContentEditPanel
                content={selectedContent}
                canEdit={canEdit}
                canManage={canManage}
                tagSuggestions={tagSuggestions}
                // `router.refresh()` alone does NOT update this panel: the rows
                // it renders from are client state (`loadList`), and a server
                // refresh only re-renders server components. Without this the
                // panel kept showing the PREVIOUS method/products after a
                // successful save — the stored row was correct, the re-seed was
                // stale (measured 2026-09-21).
                onSaved={() => {
                  // BOTH fetches, and the second one is the one that was
                  // missing (reported 2026-10-02): `loadList` refreshes the
                  // library rows the panel renders from, but the affiliate links
                  // in the Auto Schedule COMMENT come from the draft
                  // (`loadDetail`) — a separate endpoint entirely. So adding or
                  // removing a product updated the row and left the comment's
                  // links on the previous product set until a full page reload
                  // rebuilt the draft.
                  void loadList()
                  void loadDetail(selectedId)
                }}
                onDeleted={() => {
                  void loadList()
                  // Same reasoning as `onSaved`: `close()` only collapses the
                  // panel, `selectedId` is unchanged, so the effect that refetches
                  // the draft never fires. Reopening the SAME Content would then
                  // show the removed product still in the comment's links.
                  void loadDetail(selectedId)
                  close()
                }}
              />
            ) : null
          }
        />
      }
      />
      {scheduleTarget && (
        <AutoPostScheduleDialog
          key={`${scheduleTarget.queueId}:${scheduleTarget.kind ?? 'main'}`}
          target={scheduleTarget}
          onClose={() => setScheduleTarget(null)}
          onSubmitted={() => { void loadDetail(selectedId); void loadList() }}
        />
      )}
      {failureDetailTarget && (
        <MobileFailureDetailDialog
          key={failureDetailTarget.stage.id}
          target={failureDetailTarget}
          canEdit={canEdit}
          onClose={() => setFailureDetailTarget(null)}
          onReschedule={(queueId, kind) => { void autoPost(queueId, kind) }}
          onSmartReschedule={(queueId, kind) => { void smartRescheduleStage(queueId, kind) }}
          onResolveUnknown={resolveUnknownStage}
        />
      )}
      <AlertDialog
        open={cancelScheduleTarget !== null}
        onOpenChange={(open) => {
          if (!open) setCancelScheduleTarget(null)
        }}
      >
        <AlertDialogContent className="z-[60]">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {cancelScheduleTarget?.kind === 'comment'
                ? 'Batalkan jadwal komentar HP?'
                : 'Batalkan jadwal upload HP?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Slot waktu pada HP akan dilepas dan status platform kembali ke Menunggu agar bisa dijadwalkan ulang kapan saja.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Tidak</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmCancelSchedule()}>
              Ya, batalkan jadwal
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <BufferRecoveryDialog queueId={recoveryQueueId} onClose={() => setRecoveryQueueId(null)} onRecovered={() => { void loadDetail(selectedId); void loadList() }} />
      <AutoScheduleManualDialog
        target={manualTarget}
        onClose={() => setManualTarget(null)}
        onSaved={() => {
          setManualTarget(null)
          void loadDetail(selectedId)
          void loadList()
        }}
      />
      {/* The backlog form, reached from the mark on a card. Saving it is what
          makes the Content eligible, so the list is refetched — the mark has to
          clear without a page reload. */}
      <TiktokBackfillDialog
        entry={backfillEntry}
        onClose={() => setBackfillTarget(null)}
        onSaved={() => {
          setBackfillTarget(null)
          void loadList()
        }}
      />
      {/* The cart-only recorder, reached from the `Keranjang` button beside
          `Open` on the TikTok row (request 2026-09-30). Saving it is what makes
          the `Belum Ada Keranjang` badge clear, so the list is refetched — the badge
          must not keep claiming work that is done. */}
      {/* Mounted only while a cart is open, so the dialog's `ticked` state is
          seeded fresh on every open by its initializer rather than by an effect
          (the same shape `TiktokBackfillDialog` uses). */}
      {cartEntry && (
        <TikTokCartDialog
          onClose={() => setCartTarget(null)}
          unggahanId={cartEntry.unggahanId}
          publication={{
            linkUpload: sourceUploads[cartEntry.contentId]?.linkUpload ?? '',
            uploadedAt: sourceUploads[cartEntry.contentId]?.uploadedAt ?? '',
          }}
          products={cartEntry.products}
          onSaved={() => void loadList()}
        />
      )}
    </>
  )
}
