'use client'

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowUpRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronsUpDownIcon,
  ClapperboardIcon,
  HistoryIcon,
  MessageCircleIcon,
  MoreVerticalIcon,
  PencilIcon,
  PlusIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useIsMobile } from '@/hooks/use-mobile'
import { useSidebar } from '@/components/ui/sidebar'
import {
  creatorSpacePaymentLabel,
  type CreatorSpaceSubmissionView,
  type DiscussionFrameAttachment,
} from '@/lib/creator-space-types'
import {
  CREATOR_SPACE_STAFF_FILTERS,
  CREATOR_SPACE_VIEW_FILTER_LABELS,
  matchesCreatorSpaceViewFilters,
  toggleCreatorSpaceViewFilter,
  type CreatorSpaceViewFilter,
} from '@/lib/creator-space-view-filters'
import { CreatorSpaceConnectionBadge } from './creator-space-submit-feedback'
import type { CreatorSpaceConnection } from '@/hooks/use-creator-space-events'
import type { DiscussionOpenRequest } from './creator-space-workspace'
import { getSubmissionUnreadCount } from './creator-space-sidebar-inbox'
import type { CreatorSpacePreviewMedia } from './creator-space-media-preview'
import {
  CreatorSpaceLiquidStage,
  LiquidVersionPill,
  driveThumbnailUrl,
  type CreatorSpaceRevisionDetail,
} from './creator-space-liquid-stage'
import {
  CreatorSpaceLiquidDiscussion,
  compactLiquidStatusLabel,
  liquidStatusBadgeTone,
  useLiquidSheetDrag,
  type CreatorSpaceSubmissionDetail,
} from './creator-space-liquid-discussion'

type SortField = 'code' | 'creator' | 'brand' | 'submitted' | 'completed'

function renderBodyPortal(node: ReactNode) {
  if (typeof document === 'undefined') return node
  return createPortal(node, document.body)
}

const MOBILE_INITIAL_BATCH = 40
const MOBILE_BATCH_STEP = 40

const ID_DATE_WITH_YEAR = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
})
const ID_DATE_SHORT = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'short',
})
const idDateCache = new Map<string, string>()

function formatIdDate(isoOrDate: string | null, includeYear = true): string {
  if (!isoOrDate) return '—'
  const cacheKey = `${includeYear ? '1' : '0'}:${isoOrDate}`
  const cached = idDateCache.get(cacheKey)
  if (cached !== undefined) return cached
  try {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)
      ? new Date(`${isoOrDate}T00:00:00+07:00`)
      : new Date(isoOrDate)
    const formatted = (includeYear ? ID_DATE_WITH_YEAR : ID_DATE_SHORT).format(d)
    if (idDateCache.size > 1000) idDateCache.clear()
    idDateCache.set(cacheKey, formatted)
    return formatted
  } catch {
    return isoOrDate
  }
}

function extractMiniatureDriveId(value: string | undefined | null): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com') return null
    const id =
      /\/file\/d\/([\w-]{6,200})/.exec(url.pathname)?.[1] ??
      url.searchParams.get('id')
    return id && /^[\w-]{6,200}$/.test(id) ? id : null
  } catch {
    return null
  }
}

/**
 * Lightweight static thumbnail for tiny non-interactive 9:16 preview buttons on
 * mobile. Avoids booting a ~3 MB Google Drive/YouTube iframe until the user taps
 * to open the full 9:16 player.
 */
function DriveMiniatureThumbnail({
  src,
  sourceUrl,
  title,
  iconClassName = 'size-5 text-white/75',
}: {
  src?: string | null
  sourceUrl?: string | null
  title: string
  iconClassName?: string
}) {
  const fileId =
    extractMiniatureDriveId(sourceUrl) ?? extractMiniatureDriveId(src)
  const thumbUrl = fileId ? driveThumbnailUrl(fileId, 480) : null
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  if (!thumbUrl || failedUrl === thumbUrl) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-linear-to-b from-slate-800 to-slate-950">
        <ClapperboardIcon className={iconClassName} />
      </div>
    )
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      data-drive-miniature="true"
      src={thumbUrl}
      alt={title}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(thumbUrl)}
      className="pointer-events-none absolute inset-0 h-full w-full object-cover"
    />
  )
}

const MobileSubmissionCard = memo(function MobileSubmissionCard({
  row,
  mode,
  expanded,
  activeCardMedia,
  onToggleExpand,
  onOpenDiscussion,
  onOpenActionMenu,
  onExpandPreview,
  onPayment,
  onRegister,
}: {
  row: CreatorSpaceSubmissionView
  mode: 'staff' | 'creator'
  expanded: boolean
  activeCardMedia: CreatorSpacePreviewMedia | null
  onToggleExpand: (rowId: string, currentlyExpanded: boolean) => void
  onOpenDiscussion: (row: CreatorSpaceSubmissionView) => void
  onOpenActionMenu: (
    row: CreatorSpaceSubmissionView,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => void
  onExpandPreview: (rowId: string) => void
  onPayment?: (row: CreatorSpaceSubmissionView) => void
  onRegister?: (row: CreatorSpaceSubmissionView) => void
}) {
  const unread = getSubmissionUnreadCount(row)
  const paymentTag = creatorSpacePaymentLabel(row)
  const statusShort = compactLiquidStatusLabel(row.status)

  return (
    <div
      aria-expanded={expanded}
      onClick={() => onToggleExpand(row.id, expanded)}
      className={cn(
        'relative overflow-hidden rounded-[24px] transition-[background-color,box-shadow] duration-150 select-none',
        expanded
          ? 'cs-liquid-card-expanded p-3.5'
          : 'cs-liquid-card cs-pressable cursor-pointer px-3.5 py-3 [contain-intrinsic-size:auto_74px] [content-visibility:auto]',
      )}
    >
      {!expanded ? (
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="whitespace-nowrap text-[14px] font-bold tracking-[-0.015em] tabular-nums text-zinc-950">
                {row.submissionCode}
              </span>
              <span
                className={cn(
                  'inline-flex h-[20px] shrink-0 items-center rounded-full border px-2 text-[10.5px] leading-none font-semibold',
                  liquidStatusBadgeTone(row.status),
                )}
              >
                {statusShort}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[12px] font-medium text-zinc-500">
              {mode === 'staff' ? `${row.creatorName} · ` : ''}
              {row.brand} · {formatIdDate(row.createdAt, false)}
            </p>
          </div>

          <button
            type="button"
            aria-label={`Langsung buka diskusi ${row.submissionCode}`}
            onClick={(e) => {
              e.stopPropagation()
              onOpenDiscussion(row)
            }}
            className="cs-pressable relative flex size-8 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-950"
          >
            <MessageCircleIcon className="size-[18px] stroke-[1.85]" />
            {unread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] leading-none font-bold text-white ring-[1.5px] ring-white">
                {unread}
              </span>
            )}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <p className="whitespace-nowrap text-[15.5px] leading-tight font-bold tracking-[-0.02em] tabular-nums text-zinc-950">
                {row.submissionCode}
              </p>
              <span
                className={cn(
                  'inline-flex h-[20px] shrink-0 items-center rounded-full border px-2 text-[10.5px] leading-none font-semibold',
                  liquidStatusBadgeTone(row.status),
                )}
              >
                {statusShort}
              </span>
            </div>

            <button
              type="button"
              data-row-action-trigger="true"
              aria-label={`Aksi ${row.submissionCode}`}
              onClick={(e) => onOpenActionMenu(row, e)}
              className="cs-pressable -mr-1 flex size-7 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-black/[0.05] hover:text-zinc-900"
            >
              <MoreVerticalIcon className="size-4" />
            </button>
          </div>

          <div className="flex items-stretch justify-between gap-3">
            <div className="flex min-w-0 flex-1 flex-col justify-between">
              <dl className="flex flex-col gap-1.5 text-[12px]">
                {mode === 'staff' && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="shrink-0 text-zinc-400">Creator</dt>
                    <dd
                      title={row.creatorName}
                      className="min-w-0 truncate text-right font-semibold text-zinc-900"
                    >
                      {row.creatorName}
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <dt className="shrink-0 text-zinc-400">Brand</dt>
                  <dd
                    title={row.brand}
                    className="min-w-0 truncate text-right font-semibold text-zinc-800"
                  >
                    {row.brand}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="shrink-0 text-zinc-400">Submit</dt>
                  <dd className="shrink-0 font-medium text-zinc-700">
                    {formatIdDate(row.createdAt)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="shrink-0 text-zinc-400">Selesai</dt>
                  <dd className="shrink-0 font-medium text-zinc-600">
                    {formatIdDate(row.completedOn)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="shrink-0 text-zinc-400">Payment</dt>
                  <dd className="shrink-0">
                    {paymentTag === 'Ready To Pay' &&
                    mode === 'staff' &&
                    onPayment ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onPayment(row)
                        }}
                        className="cs-pressable inline-flex items-center gap-0.5 font-semibold text-sky-700"
                      >
                        <span>Ready To Pay</span>
                        <ChevronDownIcon className="size-3" />
                      </button>
                    ) : paymentTag ? (
                      <span
                        className={cn(
                          'font-semibold',
                          paymentTag === 'Paid'
                            ? 'text-emerald-600'
                            : 'text-sky-700',
                        )}
                      >
                        {paymentTag}
                      </span>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </dd>
                </div>
              </dl>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onOpenDiscussion(row)
                  }}
                  className="cs-liquid-pill cs-pressable relative inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-zinc-900"
                >
                  <MessageCircleIcon className="size-3.5 stroke-[2]" />
                  <span>Diskusi</span>
                  {unread > 0 && (
                    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] leading-none font-bold text-white">
                      {unread}
                    </span>
                  )}
                </button>

                {mode === 'staff' &&
                  row.status === 'approved' &&
                  (row.linkedContentId ? (
                    <a
                      href={`/content?item=${row.linkedContentId}`}
                      onClick={(e) => e.stopPropagation()}
                      className="cs-liquid-pill cs-pressable inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-emerald-700"
                    >
                      <span>Buka Content</span>
                      <ArrowUpRightIcon className="size-3" />
                    </a>
                  ) : (
                    onRegister && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onRegister(row)
                        }}
                        className="cs-liquid-pill cs-pressable inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-zinc-800"
                      >
                        <span>Add to Library</span>
                      </button>
                    )
                  ))}
              </div>
            </div>

            <button
              type="button"
              aria-label={`Perbesar preview ${row.submissionCode}`}
              onClick={(e) => {
                e.stopPropagation()
                onExpandPreview(row.id)
              }}
              className="cs-pressable relative flex aspect-[9/16] w-[96px] shrink-0 flex-col justify-end overflow-hidden rounded-[20px] border border-white/80 bg-slate-900 p-2 text-left shadow-md sm:w-[108px]"
            >
              {activeCardMedia && !activeCardMedia.sourceUrl ? (
                activeCardMedia.kind === 'photo' ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={activeCardMedia.url}
                    alt={row.submissionCode}
                    loading="lazy"
                    decoding="async"
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-92"
                  />
                ) : (
                  <video
                    src={activeCardMedia.url}
                    muted
                    playsInline
                    preload="metadata"
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-92"
                  />
                )
              ) : (
                <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-90">
                  <DriveMiniatureThumbnail
                    src={activeCardMedia?.url ?? row.driveUrl}
                    sourceUrl={activeCardMedia?.sourceUrl ?? row.driveUrl}
                    title={row.submissionCode}
                    iconClassName="size-6 text-white/75"
                  />
                </div>
              )}
              <span className="cs-liquid-preview-pill relative z-10 mx-auto inline-flex h-[22px] items-center rounded-full px-2.5 text-[10.5px] font-semibold tracking-tight text-slate-900">
                V{row.latestSequence}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
})

function SafeMobileTitlePill() {
  let sidebarCtx: ReturnType<typeof useSidebar> | null = null
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    sidebarCtx = useSidebar()
  } catch {
    sidebarCtx = null
  }
  if (!sidebarCtx) {
    return (
      <span className="cs-liquid-pill inline-flex h-9 items-center rounded-full px-4 text-[16px] font-bold tracking-[-0.02em] text-zinc-950">
        Creator Space
      </span>
    )
  }
  // The title pill is the only mobile navigation trigger (no extra icon); it
  // sits on the left and the navigation panel reveals from the left to match.
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={sidebarCtx.openMobile}
      onClick={() => sidebarCtx?.setOpenMobile(true)}
      className="cs-liquid-pill cs-pressable inline-flex h-9 items-center rounded-full px-3.5 text-[16px] leading-none font-bold tracking-[-0.025em] whitespace-nowrap text-zinc-950"
    >
      Creator Space
      <span className="sr-only"> · Buka navigasi</span>
    </button>
  )
}

function SidebarAutoCollapseWatcher({ active }: { active: boolean }) {
  let sidebarCtx: ReturnType<typeof useSidebar> | null = null
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    sidebarCtx = useSidebar()
  } catch {
    sidebarCtx = null
  }

  useEffect(() => {
    if (
      active &&
      sidebarCtx &&
      typeof window !== 'undefined' &&
      window.innerWidth < 1300 &&
      sidebarCtx.open
    ) {
      sidebarCtx.setOpen(false)
    }
  }, [active, sidebarCtx])

  return null
}

export function CreatorSpaceLiquidHub({
  mode,
  userName,
  rows,
  loadError,
  onRetryLoad,
  connection,
  realtimeVersion,
  filters,
  onFiltersChange,
  selectedId,
  onSelectedIdChange,
  discussionRequest,
  onDiscussionRead,
  onSubmissionMutated,
  onHistory,
  onPayment,
  onRegister,
  onOpenNewSubmission,
  onEdit,
}: {
  mode: 'staff' | 'creator'
  userName?: string
  rows: CreatorSpaceSubmissionView[]
  loadError?: boolean
  onRetryLoad?: () => void
  connection: CreatorSpaceConnection
  realtimeVersion: number
  filters: CreatorSpaceViewFilter[]
  onFiltersChange: (next: CreatorSpaceViewFilter[]) => void
  selectedId: string | null
  onSelectedIdChange: (id: string | null) => void
  discussionRequest?: DiscussionOpenRequest | null
  onDiscussionRead?: () => void
  onSubmissionMutated: () => void
  onHistory: (id: string) => void
  onPayment?: (row: CreatorSpaceSubmissionView) => void
  onRegister?: (row: CreatorSpaceSubmissionView) => void
  onOpenNewSubmission?: () => void
  onEdit?: (row: CreatorSpaceSubmissionView) => void
}) {
  const isMobile = useIsMobile()
  const base =
    mode === 'staff'
      ? '/api/creator-space/review'
      : '/api/creator-space/submissions'

  // Filter & Sort State
  const [creatorFilter, setCreatorFilter] = useState<string>('all')
  const [creatorDropdownOpen, setCreatorDropdownOpen] = useState(false)
  const [sortField, setSortField] = useState<SortField>('submitted')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')

  // Discussion & Preview State
  const [discussionOpen, setDiscussionOpen] = useState(false)
  const [mobileExpandedId, setMobileExpandedId] = useState<string | null>(null)
  const [mobileFullPreview, setMobileFullPreview] = useState(false)

  // Floating `⋮` Row Menu State
  const [rowActionMenu, setRowActionMenu] = useState<{
    row: CreatorSpaceSubmissionView
    top: number
    right: number
  } | null>(null)

  // Table Scroll-Edge Dissolve Mask State
  const [tableScrollEdges, setTableScrollEdges] = useState({
    left: false,
    right: false,
  })

  // Active Submission Detail (`revisions` & `reviews`) scoped strictly to its owning `submissionId`
  const [detailEntry, setDetailEntry] = useState<{
    submissionId: string
    data: CreatorSpaceSubmissionDetail
  } | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [activeRevisionId, setActiveRevisionId] = useState('')
  const [pendingFrameAttachment, setPendingFrameAttachment] =
    useState<DiscussionFrameAttachment | null>(null)
  const [consumedNonce, setConsumedNonce] = useState<number | null>(null)

  const tableScrollRef = useRef<HTMLDivElement>(null)
  const creatorFilterRootRef = useRef<HTMLDivElement>(null)
  const rowActionMenuRef = useRef<HTMLDivElement>(null)
  const mobileSheetRef = useRef<HTMLDivElement>(null)
  const mobileLoadMoreRef = useRef<HTMLDivElement>(null)
  const detailReqVersionRef = useRef(0)
  const detailCacheRef = useRef(new Map<string, CreatorSpaceSubmissionDetail>())
  const [mobileRenderLimit, setMobileRenderLimit] = useState(MOBILE_INITIAL_BATCH)

  const closeMobileDiscussion = useCallback(() => {
    setMobileFullPreview(false)
    setMobileExpandedId(null)
    setDiscussionOpen(false)
  }, [])

  const mobileSheetDrag = useLiquidSheetDrag({
    sheetRef: mobileSheetRef,
    onDismiss: closeMobileDiscussion,
    onTapHandle: closeMobileDiscussion,
  })

  // Lock background document scroll on mobile while full-screen Discussion or Preview is open
  useEffect(() => {
    if (!isMobile || (!discussionOpen && !mobileFullPreview)) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevOverflow
    }
  }, [discussionOpen, isMobile, mobileFullPreview])

  // Listen to custom event when Sidebar Unread Inbox item without revisionId is clicked
  useEffect(() => {
    const onOpenSub = (event: Event) => {
      if (!(event instanceof CustomEvent)) return
      const subId = (event.detail as { submissionId?: string })?.submissionId
      if (!subId) return
      onSelectedIdChange(subId)
      setMobileExpandedId(subId)
      setDiscussionOpen(true)
    }
    window.addEventListener(
      'creator-space-open-submission-discussion',
      onOpenSub,
    )
    return () =>
      window.removeEventListener(
        'creator-space-open-submission-discussion',
        onOpenSub,
      )
  }, [onSelectedIdChange])

  // Open discussion automatically when `discussionRequest` arrives (from URL, toast, or unread click)
  useEffect(() => {
    if (!discussionRequest) return
    onSelectedIdChange(discussionRequest.submissionId)
    setMobileExpandedId(discussionRequest.submissionId)
    setDiscussionOpen(true)
  }, [discussionRequest, onSelectedIdChange])

  const creatorNames = useMemo(
    () =>
      Array.from(new Set(rows.map((r) => r.creatorName))).sort((a, b) =>
        a.localeCompare(b, 'id'),
      ),
    [rows],
  )

  const filteredRows = useMemo(() => {
    const matching = rows.filter(
      (row) =>
        matchesCreatorSpaceViewFilters(row, filters) &&
        (mode === 'creator' ||
          creatorFilter === 'all' ||
          row.creatorName === creatorFilter),
    )
    return [...matching].sort((a, b) => {
      let cmp = 0
      if (sortField === 'code') {
        cmp = a.submissionCode.localeCompare(b.submissionCode, 'id', {
          numeric: true,
        })
      } else if (sortField === 'creator') {
        cmp =
          a.creatorName.localeCompare(b.creatorName, 'id') ||
          a.submissionCode.localeCompare(b.submissionCode, 'id', {
            numeric: true,
          })
      } else if (sortField === 'brand') {
        cmp =
          a.brand.localeCompare(b.brand, 'id') ||
          a.submissionCode.localeCompare(b.submissionCode, 'id', {
            numeric: true,
          })
      } else if (sortField === 'submitted') {
        cmp =
          a.createdAt.localeCompare(b.createdAt) ||
          a.submissionCode.localeCompare(b.submissionCode, 'id', {
            numeric: true,
          })
      } else {
        cmp =
          (a.completedOn ?? '').localeCompare(b.completedOn ?? '') ||
          a.submissionCode.localeCompare(b.submissionCode, 'id', {
            numeric: true,
          })
      }
      return sortDir === 'asc' ? cmp : -cmp
    })
  }, [creatorFilter, filters, mode, rows, sortDir, sortField])

  const selectedRow = useMemo(
    () => (selectedId ? rows.find((r) => r.id === selectedId) ?? null : null),
    [rows, selectedId],
  )
  // Keep a stable fallback submission in state so the right-side Discussion Panel retains its content while sliding closed
  const [lastSubmission, setLastSubmission] =
    useState<CreatorSpaceSubmissionView | null>(null)
  if (selectedRow && lastSubmission !== selectedRow) {
    setLastSubmission(selectedRow)
  }
  const panelSubmission = selectedRow ?? lastSubmission
  const detail =
    selectedRow && detailEntry?.submissionId === selectedRow.id
      ? detailEntry.data
      : null
  const panelDetail =
    panelSubmission && detailEntry?.submissionId === panelSubmission.id
      ? detailEntry.data
      : null

  // Fetch `detail` (`revisions` + `reviews`) whenever `selectedRow` ID/revision or `realtimeVersion` updates
  const selectedSubmissionId = selectedRow?.id ?? null
  const selectedSubmissionRevision = selectedRow?.revision ?? null

  const loadDetail = useCallback(
    async (
      submissionId: string,
      revision: number | null,
      signal?: AbortSignal,
      bypassCache = false,
    ) => {
      const cacheKey = `${base}:${submissionId}:${revision ?? 0}:${realtimeVersion}`
      const cached = bypassCache ? undefined : detailCacheRef.current.get(cacheKey)
      if (cached) {
        detailReqVersionRef.current += 1
        setDetailEntry({ submissionId, data: cached })
        setActiveRevisionId((prev) =>
          cached.revisions.some((item) => item.id === prev)
            ? prev
            : (cached.revisions.at(-1)?.id ?? ''),
        )
        setDetailError('')
        setDetailLoading(false)
        return
      }

      const reqVersion = ++detailReqVersionRef.current
      setDetailLoading(true)
      try {
        const res = await fetch(`${base}/${submissionId}`, { signal })
        if (!res.ok) throw new Error('failed')
        const value: CreatorSpaceSubmissionDetail = await res.json()
        if (signal?.aborted || reqVersion !== detailReqVersionRef.current) return
        if (detailCacheRef.current.size >= 50) {
          const oldest = detailCacheRef.current.keys().next().value
          if (oldest) detailCacheRef.current.delete(oldest)
        }
        detailCacheRef.current.set(cacheKey, value)
        setDetailEntry({ submissionId, data: value })
        setActiveRevisionId((prev) =>
          value.revisions.some((item) => item.id === prev)
            ? prev
            : (value.revisions.at(-1)?.id ?? ''),
        )
        setDetailError('')
      } catch {
        if (!signal?.aborted && reqVersion === detailReqVersionRef.current) {
          setDetailError('Detail kiriman tidak dapat dibaca. Coba lagi.')
        }
      } finally {
        if (!signal?.aborted && reqVersion === detailReqVersionRef.current) {
          setDetailLoading(false)
        }
      }
    },
    [base, realtimeVersion],
  )

  useEffect(() => {
    if (!selectedSubmissionId) {
      setDetailError('')
      setDetailLoading(false)
      return
    }
    const controller = new AbortController()
    void loadDetail(
      selectedSubmissionId,
      selectedSubmissionRevision,
      controller.signal,
    )
    return () => controller.abort()
  }, [
    loadDetail,
    realtimeVersion,
    selectedSubmissionId,
    selectedSubmissionRevision,
  ])

  // Apply target revision from `discussionRequest` once detail loads
  useEffect(() => {
    if (
      !detail ||
      !selectedRow ||
      discussionRequest?.submissionId !== selectedRow.id ||
      consumedNonce === discussionRequest.nonce
    ) {
      return
    }
    setConsumedNonce(discussionRequest.nonce)
    const targetRev =
      detail.revisions.find((r) => r.id === discussionRequest.revisionId)?.id ??
      detail.revisions.at(-1)?.id ??
      ''
    if (targetRev) setActiveRevisionId(targetRev)
  }, [consumedNonce, detail, discussionRequest, selectedRow])

  const activeRevision: CreatorSpaceRevisionDetail | null = useMemo(
    () =>
      detail?.revisions.find((r) => r.id === activeRevisionId) ??
      detail?.revisions.at(-1) ??
      null,
    [activeRevisionId, detail],
  )

  const panelRevision: CreatorSpaceRevisionDetail | null = useMemo(
    () =>
      panelDetail?.revisions.find((r) => r.id === activeRevisionId) ??
      panelDetail?.revisions.at(-1) ??
      null,
    [activeRevisionId, panelDetail],
  )

  const openDiscussionForRow = useCallback(
    (row: CreatorSpaceSubmissionView) => {
      const targetRev =
        row.firstUnreadRevisionId ??
        row.unreadDiscussionAuthors?.[0]?.firstUnreadRevisionId ??
        null
      if (
        !window.dispatchEvent(
          new CustomEvent('creator-space-before-discussion-open', {
            detail: { submissionId: row.id, revisionId: targetRev },
            cancelable: true,
          }),
        )
      ) {
        return
      }
      onSelectedIdChange(row.id)
      setMobileExpandedId(row.id)
      if (targetRev) setActiveRevisionId(targetRev)
      setDiscussionOpen(true)
    },
    [onSelectedIdChange],
  )

  const handleToggleMobileCard = useCallback(
    (rowId: string, currentlyExpanded: boolean) => {
      const nextExpanded = currentlyExpanded ? null : rowId
      setMobileExpandedId(nextExpanded)
      if (nextExpanded) onSelectedIdChange(rowId)
    },
    [onSelectedIdChange],
  )

  const handleExpandMobilePreview = useCallback(
    (rowId: string) => {
      onSelectedIdChange(rowId)
      setMobileFullPreview(true)
    },
    [onSelectedIdChange],
  )

  const handleOpenRowActionMenu = useCallback(
    (
      row: CreatorSpaceSubmissionView,
      event: ReactMouseEvent<HTMLButtonElement>,
    ) => {
      event.stopPropagation()
      const rect = event.currentTarget.getBoundingClientRect()
      setRowActionMenu((prev) =>
        prev?.row.id === row.id
          ? null
          : {
              row,
              top: Math.min(window.innerHeight - 110, rect.bottom + 6),
              right: Math.max(12, window.innerWidth - rect.right),
            },
      )
    },
    [],
  )

  const effectiveMobileLimit = useMemo(() => {
    const focusId = mobileExpandedId ?? selectedId
    if (!focusId) return mobileRenderLimit
    const idx = filteredRows.findIndex((r) => r.id === focusId)
    return idx >= mobileRenderLimit
      ? Math.min(filteredRows.length, idx + 12)
      : mobileRenderLimit
  }, [filteredRows, mobileExpandedId, mobileRenderLimit, selectedId])

  useEffect(() => {
    if (!isMobile || effectiveMobileLimit >= filteredRows.length) return
    const sentinel = mobileLoadMoreRef.current
    if (!sentinel || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setMobileRenderLimit((prev) =>
            Math.min(filteredRows.length, prev + MOBILE_BATCH_STEP),
          )
        }
      },
      { rootMargin: '360px 0px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [effectiveMobileLimit, filteredRows.length, isMobile])

  const handleDesktopRowClick = (row: CreatorSpaceSubmissionView) => {
    const unread = getSubmissionUnreadCount(row)
    const isSelected = selectedId === row.id
    if (unread > 0) {
      openDiscussionForRow(row)
      return
    }
    if (isSelected) {
      onSelectedIdChange(null)
      setDiscussionOpen(false)
    } else {
      onSelectedIdChange(row.id)
    }
  }

  // Close popovers on outside click or Escape
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (!creatorFilterRootRef.current?.contains(target)) {
        setCreatorDropdownOpen(false)
      }
      if (
        !rowActionMenuRef.current?.contains(target) &&
        !(
          target instanceof Element &&
          target.closest('[data-row-action-trigger="true"]')
        )
      ) {
        setRowActionMenu(null)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCreatorDropdownOpen(false)
        setRowActionMenu(null)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  // Dynamic Scroll-Edge Dissolve Mask Tracking for Desktop Pill Table
  const threePanelActive = Boolean(selectedRow && discussionOpen)

  const updateTableScrollEdges = useCallback(() => {
    const el = tableScrollRef.current
    if (!el) return
    const left = el.scrollLeft > 3
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 3
    setTableScrollEdges((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right },
    )
  }, [])

  useEffect(() => {
    const el = tableScrollRef.current
    if (!el) return
    updateTableScrollEdges()
    const observer = new ResizeObserver(() => updateTableScrollEdges())
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    const timer = window.setTimeout(updateTableScrollEdges, 260)
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [
    filteredRows.length,
    mode,
    selectedRow,
    threePanelActive,
    updateTableScrollEdges,
  ])

  const tableMaskGradient =
    tableScrollEdges.left && tableScrollEdges.right
      ? 'linear-gradient(to right, transparent 0px, rgba(0,0,0,0.22) 10px, rgba(0,0,0,0.68) 24px, #000 42px, #000 calc(100% - 42px), rgba(0,0,0,0.68) calc(100% - 24px), rgba(0,0,0,0.22) calc(100% - 10px), transparent 100%)'
      : tableScrollEdges.left
        ? 'linear-gradient(to right, transparent 0px, rgba(0,0,0,0.22) 10px, rgba(0,0,0,0.68) 24px, #000 42px, #000 100%)'
        : tableScrollEdges.right
          ? 'linear-gradient(to right, #000 0px, #000 calc(100% - 42px), rgba(0,0,0,0.68) calc(100% - 24px), rgba(0,0,0,0.22) calc(100% - 10px), transparent 100%)'
          : undefined

  const availableFilters = useMemo(
    () =>
      CREATOR_SPACE_STAFF_FILTERS.filter(
        (f) => f !== 'all' && (mode === 'staff' || f !== 'add_to_library'),
      ),
    [mode],
  )

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDir('asc')
    }
  }

  const filterBarNode = (
    <div className="relative z-30 flex shrink-0 items-center gap-2">
      <div className="cs-liquid-pill min-w-0 flex-1 rounded-full p-1">
        <div
          role="group"
          aria-label="Filter kiriman"
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              e.currentTarget.scrollLeft += e.deltaY
            }
          }}
          style={{
            WebkitMaskImage:
              'linear-gradient(to right, #000 0px, #000 calc(100% - 18px), transparent 100%)',
            maskImage:
              'linear-gradient(to right, #000 0px, #000 calc(100% - 18px), transparent 100%)',
          }}
          className="flex items-center gap-1 overflow-x-auto pr-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <button
            type="button"
            aria-pressed={filters.length === 0}
            onClick={() => onFiltersChange([])}
            className={cn(
              'cs-pressable shrink-0 rounded-full border px-3 py-1 text-[12.5px] font-semibold whitespace-nowrap',
              filters.length === 0
                ? 'border-transparent bg-[#141416] text-white shadow-2xs'
                : 'border-transparent bg-transparent text-zinc-500 hover:bg-black/[0.04] hover:text-zinc-950',
            )}
          >
            All
          </button>

          {availableFilters.map((filter) => {
            const active = filters.includes(filter)
            return (
              <button
                key={filter}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onFiltersChange(toggleCreatorSpaceViewFilter(filters, filter))
                }
                className={cn(
                  'cs-pressable shrink-0 rounded-full border px-3 py-1 text-[12.5px] font-semibold whitespace-nowrap',
                  active
                    ? 'border-transparent bg-[#141416] text-white shadow-2xs'
                    : 'border-transparent bg-transparent text-zinc-500 hover:bg-black/[0.04] hover:text-zinc-950',
                )}
              >
                {CREATOR_SPACE_VIEW_FILTER_LABELS[filter]}
              </button>
            )
          })}
        </div>
      </div>

      {mode === 'staff' ? (
        <div ref={creatorFilterRootRef} className="relative shrink-0">
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={creatorDropdownOpen}
            aria-label="Filter nama creator"
            onClick={() => setCreatorDropdownOpen((prev) => !prev)}
            className={cn(
              'cs-pressable inline-flex h-[36px] items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold whitespace-nowrap',
              creatorFilter !== 'all'
                ? 'border border-transparent bg-[#141416] text-white shadow-2xs'
                : 'cs-liquid-pill text-zinc-800',
            )}
          >
            <span className="max-w-[110px] truncate">
              {creatorFilter === 'all' ? 'Creator' : creatorFilter}
            </span>
            <ChevronDownIcon
              className={cn(
                'size-3.5 shrink-0 transition-transform duration-200',
                creatorFilter !== 'all' ? 'text-white/75' : 'text-zinc-400',
                creatorDropdownOpen && 'rotate-180',
              )}
            />
          </button>

          {creatorDropdownOpen && (
            <div
              role="listbox"
              aria-label="Pilih nama creator"
              style={{ transformOrigin: 'top right' }}
              className="cs-msg-live absolute top-[calc(100%+6px)] right-0 z-50 flex max-h-64 w-52 flex-col gap-0.5 overflow-y-auto rounded-2xl border border-black/[0.08] bg-white/96 p-1.5 shadow-[0_18px_44px_rgba(0,0,0,0.10)] backdrop-blur-2xl"
            >
              <button
                type="button"
                role="option"
                aria-selected={creatorFilter === 'all'}
                onClick={() => {
                  setCreatorFilter('all')
                  setCreatorDropdownOpen(false)
                }}
                className={cn(
                  'cs-pressable flex items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-medium',
                  creatorFilter === 'all'
                    ? 'bg-zinc-900/[0.07] font-semibold text-zinc-950'
                    : 'text-zinc-600 hover:bg-zinc-900/[0.04] hover:text-zinc-950',
                )}
              >
                <span>Semua Creator</span>
                {creatorFilter === 'all' && (
                  <CheckIcon className="size-3.5 shrink-0 text-zinc-950" />
                )}
              </button>

              {creatorNames.map((name) => {
                const active = creatorFilter === name
                return (
                  <button
                    key={name}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      setCreatorFilter(name)
                      setCreatorDropdownOpen(false)
                    }}
                    className={cn(
                      'cs-pressable flex items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-medium',
                      active
                        ? 'bg-zinc-900/[0.07] font-semibold text-zinc-950'
                        : 'text-zinc-600 hover:bg-zinc-900/[0.04] hover:text-zinc-950',
                    )}
                  >
                    <span className="truncate">{name}</span>
                    {active && (
                      <CheckIcon className="size-3.5 shrink-0 text-zinc-950" />
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        onOpenNewSubmission && (
          <button
            type="button"
            aria-label="+ New Content"
            title="Tambah konten baru"
            onClick={onOpenNewSubmission}
            className="cs-pressable inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-[#141416] text-white shadow-[0_6px_18px_rgba(0,0,0,0.14)] hover:bg-zinc-800"
          >
            <PlusIcon className="size-4.5 stroke-[2.5]" />
          </button>
        )
      )}
    </div>
  )

  return (
    <div
      style={{
        colorScheme: 'light',
        background:
          'radial-gradient(circle at 14% 12%, #ffffff 0%, transparent 48%), radial-gradient(circle at 88% 24%, rgba(214, 226, 244, 0.72) 0%, transparent 52%), radial-gradient(circle at 22% 62%, rgba(232, 226, 246, 0.52) 0%, transparent 54%), linear-gradient(168deg, #f9fafc 0%, #f0f3f8 52%, #e9edf4 100%)',
      }}
      className="cs-liquid-surface relative -mx-4 -my-4 flex min-h-dvh w-[calc(100%+2rem)] flex-col gap-3 overflow-hidden rounded-none px-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-3 text-zinc-950 sm:mx-0 sm:my-0 sm:min-h-[calc(100dvh-2.25rem)] sm:w-full sm:gap-3.5 sm:rounded-[26px] sm:border sm:border-white/80 sm:p-4 sm:shadow-[0_14px_40px_-12px_rgba(15,23,42,0.10)] md:h-[calc(100dvh-3rem)] md:min-h-[600px] md:p-5"
    >
      <SidebarAutoCollapseWatcher active={!isMobile && threePanelActive} />

      {/* Subtle Pearlescent Caustic Glows (pure radial gradients; no `filter: blur`, which is costly to repaint) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-[6%] left-[4%] h-72 w-96 -rotate-12 rounded-full opacity-90"
        style={{
          background:
            'radial-gradient(closest-side, rgba(255, 255, 255, 1) 0%, rgba(255, 255, 255, 0) 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-[18%] bottom-[8%] h-80 w-80 rotate-12 rounded-full opacity-80"
        style={{
          background:
            'radial-gradient(closest-side, rgba(199, 216, 242, 0.62) 0%, rgba(255, 255, 255, 0) 100%)',
        }}
      />

      {/* ROW 1: Top Header */}
      <header className="relative z-20 flex shrink-0 items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {isMobile ? (
            <SafeMobileTitlePill />
          ) : (
            <h1 className="text-[21px] leading-none font-bold tracking-[-0.025em] text-zinc-950">
              Creator Space
            </h1>
          )}
          {mode === 'creator' && userName && (
            <span aria-label="Creator aktif" className="sr-only">
              {userName}
            </span>
          )}
          {connection !== 'live' && (
            <CreatorSpaceConnectionBadge connection={connection} />
          )}
        </div>

      </header>

      {/* =====================================================================
          MOBILE LAYOUT (< 768px): Expandable Liquid Glass Cards + Bottom Sheet
          ===================================================================== */}
      {isMobile ? (
        <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-3">
          {filterBarNode}

          {loadError ? (
            <div className="cs-liquid-card flex flex-col items-center justify-center gap-2.5 rounded-3xl p-8 text-center">
              <p className="text-sm font-medium text-zinc-600">
                Gagal memuat daftar kiriman.
              </p>
              {onRetryLoad && (
                <button
                  type="button"
                  onClick={onRetryLoad}
                  className="cs-pressable rounded-full bg-[#141416] px-4 py-1.5 text-xs font-semibold text-white"
                >
                  Coba lagi
                </button>
              )}
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="cs-liquid-card flex flex-1 flex-col items-center justify-center rounded-3xl p-8 text-center">
              <p className="text-sm font-medium text-zinc-400">
                Belum ada kiriman pada filter ini.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5 pb-6">
              {filteredRows.slice(0, effectiveMobileLimit).map((row) => {
                const expanded = mobileExpandedId === row.id
                const activeCardMedia =
                  expanded && selectedRow?.id === row.id
                    ? (activeRevision?.media?.[0] ?? null)
                    : null
                return (
                  <MobileSubmissionCard
                    key={row.id}
                    row={row}
                    mode={mode}
                    expanded={expanded}
                    activeCardMedia={activeCardMedia}
                    onToggleExpand={handleToggleMobileCard}
                    onOpenDiscussion={openDiscussionForRow}
                    onOpenActionMenu={handleOpenRowActionMenu}
                    onExpandPreview={handleExpandMobilePreview}
                    onPayment={onPayment}
                    onRegister={onRegister}
                  />
                )
              })}
              {effectiveMobileLimit < filteredRows.length && (
                <div
                  ref={mobileLoadMoreRef}
                  aria-hidden="true"
                  className="h-4 w-full shrink-0"
                />
              )}
            </div>
          )}

          {/* Mobile Outside-Discussion Full 9:16 Preview (portaled to `document.body` to escape `@container/main` containing block!) */}
          {selectedRow &&
            mobileFullPreview &&
            !discussionOpen &&
            renderBodyPortal(
              <div className="fixed inset-x-0 top-[64px] bottom-0 z-50 flex items-center justify-center p-3">
                <div
                  aria-hidden="true"
                  onClick={() => setMobileFullPreview(false)}
                  className="absolute inset-0 bg-slate-950/45"
                />
                <div className="relative z-10 aspect-[9/16] h-full max-h-[calc(100dvh-88px)] max-w-[92vw]">
                  <CreatorSpaceLiquidStage
                    submission={selectedRow}
                    revisions={detail?.revisions ?? []}
                    activeRevision={activeRevision}
                    detailLoading={detailLoading}
                    detailError={detailError}
                    onRetryDetail={() =>
                      void loadDetail(
                        selectedRow.id,
                        selectedRow.revision,
                        undefined,
                        true,
                      )
                    }
                    allowAnnotate={false}
                    discussionOpen={false}
                    unreadCount={getSubmissionUnreadCount(selectedRow)}
                    variant="mobile-full"
                    onSelectRevision={setActiveRevisionId}
                    onOpenDiscussion={() => {
                      setMobileFullPreview(false)
                      setDiscussionOpen(true)
                    }}
                    onCloseStage={() => setMobileFullPreview(false)}
                    onAttachFrameToChat={(att) => {
                      setPendingFrameAttachment(att)
                      setMobileFullPreview(false)
                      setDiscussionOpen(true)
                    }}
                  />
                </div>
              </div>,
            )}

          {/* Mobile Full-Viewport Clean White Liquid Glass Discussion Stage (portaled to `document.body` to escape `@container/main` `contain: layout`!) */}
          {selectedRow &&
            discussionOpen &&
            renderBodyPortal(
              (() => {
              const activeMedia = activeRevision?.media?.[0] ?? null
              const activeDriveUrl =
                activeRevision?.driveUrl ?? selectedRow.driveUrl

              return (
                <div
                  style={{
                    colorScheme: 'light',
                    background:
                      'radial-gradient(circle at 14% 12%, #ffffff 0%, transparent 48%), radial-gradient(circle at 88% 24%, rgba(214, 226, 244, 0.72) 0%, transparent 52%), radial-gradient(circle at 22% 62%, rgba(232, 226, 246, 0.52) 0%, transparent 54%), linear-gradient(168deg, #f9fafc 0%, #f0f3f8 52%, #e9edf4 100%)',
                  }}
                  className="cs-liquid-surface fixed inset-0 z-50 overflow-hidden text-zinc-950"
                >
                  {/* Clean-White Pearlescent Caustics (pure radial gradients, no GPU blur filter) */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-[6%] -left-14 h-64 w-76 -rotate-12 rounded-full opacity-95"
                    style={{
                      background:
                        'radial-gradient(closest-side, rgba(255, 255, 255, 1) 0%, rgba(255, 255, 255, 0) 100%)',
                    }}
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-[26%] -right-14 h-68 w-68 rotate-12 rounded-full opacity-85"
                    style={{
                      background:
                        'radial-gradient(closest-side, rgba(199, 216, 242, 0.62) 0%, rgba(255, 255, 255, 0) 100%)',
                    }}
                  />

                  {/* TOP-LEFT DISCUSSION HEADER ABOVE DRAWER:
                      - `[‹]` Back button + Submission Code + Status Badge + `Creator · Brand`
                      - `LiquidVersionPill` (`V1 V2…`) aligned flush with bottom of docked 9:16 mini-player */}
                  <div className="absolute inset-x-0 top-[calc(env(safe-area-inset-top,0px)+14px)] z-25 flex h-[138.5px] flex-col justify-between pr-[106px] pl-4">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <button
                        type="button"
                        aria-label="Kembali ke daftar konten"
                        onClick={closeMobileDiscussion}
                        className="cs-liquid-pill cs-pressable inline-flex size-8.5 shrink-0 items-center justify-center rounded-full text-zinc-700 hover:text-zinc-950"
                      >
                        <ChevronLeftIcon className="size-4 stroke-[2.4]" />
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="whitespace-nowrap text-[16.5px] leading-tight font-bold tracking-[-0.025em] tabular-nums text-zinc-950">
                            {selectedRow.submissionCode}
                          </p>
                          <span
                            className={cn(
                              'inline-flex h-[19px] shrink-0 items-center rounded-full border px-2 text-[11px] leading-none font-semibold',
                              liquidStatusBadgeTone(selectedRow.status),
                            )}
                          >
                            {compactLiquidStatusLabel(selectedRow.status)}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[12.5px] leading-tight font-medium text-zinc-500">
                          {mode === 'staff'
                            ? `${selectedRow.creatorName} · ${selectedRow.brand}`
                            : selectedRow.brand}
                        </p>
                      </div>
                    </div>

                    {detail && detail.revisions.length > 0 ? (
                      <LiquidVersionPill
                        revisions={detail.revisions}
                        activeRevisionId={activeRevision?.id ?? ''}
                        onSelect={setActiveRevisionId}
                        variant="drawer"
                      />
                    ) : (
                      <div className="cs-liquid-pill flex h-8 w-fit items-center rounded-full p-1">
                        <span className="inline-flex h-6 min-w-8 items-center justify-center rounded-full bg-[#141416] px-2.5 text-[11.5px] font-semibold text-white shadow-2xs">
                          V{selectedRow.latestSequence}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* TOP-RIGHT DOCKED 9:16 MINI-PLAYER (`78 × 138.5px`, live preview, tap or pull down to expand) */}
                  <button
                    type="button"
                    aria-label="Perbesar preview dan anotasi frame"
                    onClick={() => setMobileFullPreview(true)}
                    onPointerDown={(e) => {
                      const startY = e.clientY
                      const onMove = (ev: PointerEvent) => {
                        if (ev.clientY - startY > 24) {
                          window.removeEventListener('pointermove', onMove)
                          setMobileFullPreview(true)
                        }
                      }
                      const onEnd = () => {
                        window.removeEventListener('pointermove', onMove)
                        window.removeEventListener('pointerup', onEnd)
                        window.removeEventListener('pointercancel', onEnd)
                      }
                      window.addEventListener('pointermove', onMove)
                      window.addEventListener('pointerup', onEnd)
                      window.addEventListener('pointercancel', onEnd)
                    }}
                    style={{
                      boxShadow:
                        '0 18px 38px rgba(15, 23, 42, 0.18), inset 0 0 0 1.5px rgba(255, 255, 255, 0.95)',
                    }}
                    className={cn(
                      'cs-pressable absolute top-[calc(env(safe-area-inset-top,0px)+14px)] right-4 z-30 h-[138.5px] w-[78px] touch-none overflow-hidden rounded-[18px] border border-white/95 bg-slate-900 select-none',
                      mobileFullPreview && 'pointer-events-none opacity-0',
                    )}
                  >
                    {activeMedia && !activeMedia.sourceUrl ? (
                      activeMedia.kind === 'photo' ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={activeMedia.url}
                          alt={selectedRow.submissionCode}
                          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                        />
                      ) : (
                        <video
                          src={activeMedia.url}
                          muted
                          playsInline
                          preload="metadata"
                          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                        />
                      )
                    ) : (
                      <div className="pointer-events-none absolute inset-0 overflow-hidden">
                        <DriveMiniatureThumbnail
                          src={activeMedia?.url ?? activeDriveUrl}
                          sourceUrl={activeMedia?.sourceUrl ?? activeDriveUrl}
                          title={selectedRow.submissionCode}
                          iconClassName="size-5 text-white/75"
                        />
                      </div>
                    )}
                  </button>

                  {/* DRAGGABLE PURE-WHITE LIQUID SHEET DRAWER (Kept mounted even while `mobileFullPreview` is expanded so draft & scroll never reset!) */}
                  <div
                    ref={mobileSheetRef}
                    role="dialog"
                    aria-modal={!mobileFullPreview}
                    aria-label={`Diskusi ${selectedRow.submissionCode}`}
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(255, 255, 255, 0.97) 0%, rgba(252, 252, 253, 0.99) 54%, #ffffff 100%)',
                      boxShadow:
                        'inset 0 1px 0 rgba(255, 255, 255, 1), 0 -14px 36px rgba(0, 0, 0, 0.06)',
                    }}
                    className="absolute inset-x-0 top-[calc(env(safe-area-inset-top,0px)+168px)] bottom-0 z-20 flex flex-col overflow-hidden rounded-t-[34px] border-t border-black/[0.06] text-zinc-900 will-change-transform"
                  >
                    <CreatorSpaceLiquidDiscussion
                      mode={mode}
                      submission={selectedRow}
                      detail={detail}
                      revision={activeRevision}
                      active={discussionOpen}
                      mobile={true}
                      realtimeVersion={realtimeVersion}
                      externalPendingAttachment={pendingFrameAttachment}
                      onConsumeExternalAttachment={() =>
                        setPendingFrameAttachment(null)
                      }
                      onSelectRevision={setActiveRevisionId}
                      onClose={closeMobileDiscussion}
                      onDiscussionRead={onDiscussionRead}
                      onSubmissionMutated={onSubmissionMutated}
                      dragHandlers={mobileSheetDrag}
                    />
                  </div>

                  {/* EXPANDED FULL 9:16 ANNOTATABLE PREVIEW OVERLAY (when mini-player is tapped/pulled down) */}
                  {mobileFullPreview && (
                    <div className="absolute inset-0 z-40 flex items-center justify-center p-4">
                      <div
                        aria-hidden="true"
                        onClick={() => setMobileFullPreview(false)}
                        className="absolute inset-0 bg-slate-950/60"
                      />
                      <div className="cs-msg-live relative z-10 aspect-[9/16] h-full max-h-[min(624px,calc(100dvh-36px))] max-w-[calc(100vw-32px)]">
                        <CreatorSpaceLiquidStage
                          submission={selectedRow}
                          revisions={detail?.revisions ?? []}
                          activeRevision={activeRevision}
                          detailLoading={detailLoading}
                          detailError={detailError}
                          onRetryDetail={() =>
                            void loadDetail(
                              selectedRow.id,
                              selectedRow.revision,
                              undefined,
                              true,
                            )
                          }
                          allowAnnotate={
                            !!activeRevision &&
                            activeRevision.sequence ===
                              selectedRow.latestSequence
                          }
                          discussionOpen={true}
                          unreadCount={getSubmissionUnreadCount(selectedRow)}
                          variant="mobile-full"
                          onSelectRevision={setActiveRevisionId}
                          onOpenDiscussion={() => setMobileFullPreview(false)}
                          onCloseStage={() => setMobileFullPreview(false)}
                          onAttachFrameToChat={(att) => {
                            setPendingFrameAttachment(att)
                            setMobileFullPreview(false)
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )
            })(),
            )}
        </div>
      ) : (
        /* ===================================================================
           DESKTOP WEB LAYOUT (>= 768px):
           2 Panels by Default (Left Tabular Pill-per-Pill List + Right Preview / Empty Metric Panel)
           + Smooth Right-Edge Slide-In/Out 3rd Discussion Panel
           =================================================================== */
        <div className="relative z-10 flex min-h-0 flex-1 items-stretch">
          {/* PANEL 1 (LEFT): Filter Bar + Non-Expanding Tabular Pill-per-Pill List */}
          <section
            aria-label="Daftar kiriman konten"
            className="relative z-10 flex min-h-0 min-w-[220px] flex-1 flex-col gap-3"
          >
            {filterBarNode}

            <div
              ref={tableScrollRef}
              onScroll={() => {
                updateTableScrollEdges()
                if (rowActionMenu !== null) setRowActionMenu(null)
              }}
              onWheel={(e) => {
                if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  e.currentTarget.scrollLeft += e.deltaY
                }
              }}
              style={
                tableMaskGradient
                  ? {
                      WebkitMaskImage: tableMaskGradient,
                      maskImage: tableMaskGradient,
                    }
                  : undefined
              }
              className="min-h-0 flex-1 overflow-auto px-1.5 pt-0.5 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {loadError ? (
                <div className="cs-liquid-card flex h-44 flex-col items-center justify-center gap-2.5 rounded-3xl p-6 text-center">
                  <p className="text-sm font-medium text-zinc-600">
                    Gagal memuat daftar kiriman.
                  </p>
                  {onRetryLoad && (
                    <button
                      type="button"
                      onClick={onRetryLoad}
                      className="cs-pressable rounded-full bg-[#141416] px-4 py-1.5 text-xs font-semibold text-white"
                    >
                      Coba lagi
                    </button>
                  )}
                </div>
              ) : filteredRows.length === 0 ? (
                <div className="cs-liquid-card flex h-44 flex-col items-center justify-center rounded-3xl p-6 text-center">
                  <p className="text-[13.5px] font-medium text-zinc-400">
                    Belum ada kiriman pada filter ini.
                  </p>
                </div>
              ) : (
                (() => {
                  const wrapperMinWClass =
                    mode === 'staff' ? 'min-w-[998px]' : 'min-w-[758px]'
                  const gridColsClass =
                    mode === 'staff'
                      ? 'grid-cols-[92px_minmax(102px,1.05fr)_minmax(124px,1.35fr)_minmax(98px,1.05fr)_minmax(96px,0.95fr)_minmax(96px,0.95fr)_108px_112px_28px]'
                      : 'grid-cols-[92px_minmax(106px,1.1fr)_minmax(110px,1.15fr)_minmax(100px,1fr)_minmax(100px,1fr)_108px_28px]'

                  const renderSortHeader = (label: string, field: SortField) => {
                    const active = sortField === field
                    return (
                      <button
                        type="button"
                        onClick={() => toggleSort(field)}
                        className={cn(
                          'inline-flex min-w-0 w-fit max-w-full items-center gap-0.5 text-left transition-colors hover:text-zinc-800',
                          active
                            ? 'font-bold text-zinc-800'
                            : 'font-semibold text-zinc-400',
                        )}
                      >
                        <span className="truncate">{label}</span>
                        <ChevronsUpDownIcon
                          className={cn(
                            'size-3 shrink-0',
                            active ? 'text-zinc-800' : 'text-zinc-400/80',
                          )}
                        />
                      </button>
                    )
                  }

                  return (
                    <div
                      className={cn(
                        'flex w-full flex-col gap-2',
                        wrapperMinWClass,
                      )}
                    >
                      {/* Column Header Row */}
                      <div
                        className={cn(
                          'grid w-full items-center gap-3.5 py-1 pr-2.5 pl-3.5 text-[11px] select-none',
                          gridColsClass,
                        )}
                      >
                        <span className="font-semibold text-zinc-400">
                          Status
                        </span>
                        {renderSortHeader('Kode Konten', 'code')}
                        {mode === 'staff' &&
                          renderSortHeader('Creator', 'creator')}
                        {renderSortHeader('Brand', 'brand')}
                        {renderSortHeader('Tanggal Submit', 'submitted')}
                        {renderSortHeader('Tanggal Selesai', 'completed')}
                        <span className="font-semibold text-zinc-400">
                          Payment
                        </span>
                        {mode === 'staff' && (
                          <span className="font-semibold text-zinc-400">
                            Sync To Library
                          </span>
                        )}
                        <span aria-hidden="true" />
                      </div>

                      {/* Pill-per-Pill Rows */}
                      {filteredRows.map((row) => {
                        const isSelected = selectedRow?.id === row.id
                        const statusShort = compactLiquidStatusLabel(row.status)
                        const unread = getSubmissionUnreadCount(row)
                        const paymentTag = creatorSpacePaymentLabel(row)
                        const submittedLabel = formatIdDate(row.createdAt)
                        const completedLabel = formatIdDate(row.completedOn)

                        return (
                          <div
                            key={row.id}
                            role="row"
                            tabIndex={0}
                            aria-selected={isSelected}
                            aria-label={`Pilih konten ${row.submissionCode}`}
                            onClick={() => handleDesktopRowClick(row)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                handleDesktopRowClick(row)
                              }
                            }}
                            style={
                              isSelected
                                ? {
                                    background:
                                      'linear-gradient(135deg, rgba(219, 234, 254, 0.88) 0%, rgba(239, 246, 255, 0.92) 50%, rgba(224, 231, 255, 0.84) 100%)',
                                    boxShadow:
                                      'inset 0 1.5px 1px rgba(255, 255, 255, 1), 0 0 0 1.75px rgba(59, 130, 246, 0.55), 0 10px 24px -6px rgba(37, 99, 235, 0.16)',
                                  }
                                : undefined
                            }
                            className={cn(
                              'cs-pressable relative grid h-[56px] w-full shrink-0 cursor-pointer items-center gap-3.5 overflow-hidden rounded-[22px] pr-2.5 pl-3.5 transition-[background-color,box-shadow] duration-150 select-none [contain-intrinsic-size:auto_56px] [content-visibility:auto] focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:outline-none',
                              gridColsClass,
                              !isSelected && 'cs-liquid-card',
                            )}
                          >
                            {/* Specular Meniscus Highlight */}
                            <div
                              aria-hidden="true"
                              style={{
                                background: isSelected
                                  ? 'linear-gradient(125deg, rgba(255,255,255,0.62) 0%, rgba(255,255,255,0.08) 42%, rgba(255,255,255,0.38) 100%)'
                                  : 'linear-gradient(128deg, rgba(255,255,255,0.82) 0%, rgba(255,255,255,0.06) 34%, rgba(186,204,230,0.12) 60%, rgba(255,255,255,0.62) 100%)',
                              }}
                              className="pointer-events-none absolute inset-0 z-0 rounded-[inherit]"
                            />

                            {/* Left Active Indicator Bar */}
                            {isSelected && (
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute top-3 bottom-3 left-1.5 z-10 w-1 rounded-full bg-blue-500"
                              />
                            )}

                            {/* COL 1: Status Badge (left) + Vertically Aligned Bare Discuss Icon (fixed right track) */}
                            <div className="relative z-10 flex w-full min-w-0 items-center justify-between">
                              <span
                                className={cn(
                                  'inline-flex h-[21px] shrink-0 items-center rounded-full border px-2 text-[10.5px] leading-none font-semibold',
                                  liquidStatusBadgeTone(row.status),
                                )}
                              >
                                {statusShort}
                              </span>

                              <button
                                type="button"
                                aria-label={`Buka diskusi ${row.submissionCode}`}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openDiscussionForRow(row)
                                }}
                                className={cn(
                                  'cs-pressable relative flex size-7 shrink-0 items-center justify-center rounded-full transition-colors',
                                  discussionOpen && isSelected
                                    ? 'bg-zinc-900 text-white'
                                    : 'text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-950',
                                )}
                              >
                                <MessageCircleIcon className="size-[16.5px] stroke-[1.9]" />
                                {unread > 0 && (
                                  <span className="absolute -top-0.5 -right-0.5 flex h-[14px] min-w-[14px] items-center justify-center rounded-full bg-rose-500 px-[3.5px] text-[8.5px] leading-none font-bold text-white ring-[1.5px] ring-white">
                                    {unread}
                                  </span>
                                )}
                              </button>
                            </div>

                            {/* COL 2: Kode Konten */}
                            <span
                              title={row.submissionCode}
                              className="relative z-10 min-w-0 truncate text-[13px] font-bold tracking-[-0.015em] tabular-nums text-zinc-950"
                            >
                              {row.submissionCode}
                            </span>

                            {/* COL 3: Creator (Staff only) */}
                            {mode === 'staff' && (
                              <span
                                title={row.creatorName}
                                className="relative z-10 min-w-0 truncate text-[13px] font-medium text-zinc-700"
                              >
                                {row.creatorName}
                              </span>
                            )}

                            {/* COL 4: Brand */}
                            <span
                              title={row.brand}
                              className="relative z-10 min-w-0 truncate text-[13px] font-semibold text-zinc-800"
                            >
                              {row.brand}
                            </span>

                            {/* COL 5: Tanggal Submit */}
                            <span
                              title={submittedLabel}
                              className="relative z-10 min-w-0 truncate text-[12.5px] font-medium text-zinc-600"
                            >
                              {submittedLabel}
                            </span>

                            {/* COL 6: Tanggal Selesai */}
                            <span
                              title={
                                row.completedOn ? completedLabel : undefined
                              }
                              className="relative z-10 min-w-0 truncate text-[12.5px] font-medium text-zinc-500"
                            >
                              {completedLabel}
                            </span>

                            {/* COL 7: Payment */}
                            <div className="relative z-10 flex min-w-0 items-center">
                              {paymentTag === 'Ready To Pay' &&
                              mode === 'staff' &&
                              onPayment ? (
                                <button
                                  type="button"
                                  aria-label={`Payment ${row.submissionCode}`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    onPayment(row)
                                  }}
                                  className="cs-pressable inline-flex h-[23px] shrink-0 items-center gap-0.5 rounded-full border border-sky-500/25 bg-sky-500/10 px-2.5 text-[10.5px] font-semibold whitespace-nowrap text-sky-700 hover:bg-sky-500/18"
                                >
                                  <span>Ready To Pay</span>
                                  <ChevronDownIcon className="size-3 stroke-[2.2]" />
                                </button>
                              ) : paymentTag ? (
                                <span
                                  className={cn(
                                    'inline-flex h-[23px] shrink-0 items-center rounded-full border px-2.5 text-[10.5px] font-semibold whitespace-nowrap',
                                    paymentTag === 'Paid'
                                      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700'
                                      : 'border-sky-500/25 bg-sky-500/10 text-sky-700',
                                  )}
                                >
                                  {paymentTag}
                                </span>
                              ) : (
                                <span className="text-[12.5px] font-medium text-zinc-400">
                                  —
                                </span>
                              )}
                            </div>

                            {/* COL 8: Sync To Library (Staff only) */}
                            {mode === 'staff' && (
                              <div className="relative z-10 flex min-w-0 items-center">
                                {row.linkedContentId ? (
                                  <a
                                    href={`/content?item=${row.linkedContentId}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="cs-pressable inline-flex h-[23px] shrink-0 items-center gap-0.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 text-[10.5px] font-semibold whitespace-nowrap text-emerald-700 hover:bg-emerald-500/16"
                                  >
                                    <span>Buka Content</span>
                                    <ArrowUpRightIcon className="size-3 shrink-0 stroke-[2.2]" />
                                  </a>
                                ) : row.status === 'approved' && onRegister ? (
                                  <button
                                    type="button"
                                    aria-label={`Tambahkan ${row.submissionCode} ke Content Library`}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onRegister(row)
                                    }}
                                    className="cs-pressable inline-flex h-[23px] shrink-0 items-center gap-0.5 rounded-full border border-black/[0.09] bg-white/85 px-2.5 text-[10.5px] font-semibold whitespace-nowrap text-zinc-800 shadow-2xs transition-colors hover:border-zinc-900 hover:bg-[#141416] hover:text-white"
                                  >
                                    <span>Add to Library</span>
                                  </button>
                                ) : (
                                  <span className="text-[12.5px] font-medium text-zinc-300">
                                    —
                                  </span>
                                )}
                              </div>
                            )}

                            {/* COL 9: Three-Dots (`⋮`) Actions Menu Trigger (`Edit` / `Riwayat`) */}
                            <div className="relative z-10 flex items-center justify-end">
                              <button
                                type="button"
                                data-row-action-trigger="true"
                                aria-haspopup="menu"
                                aria-expanded={
                                  rowActionMenu?.row.id === row.id
                                }
                                aria-label={`Aksi ${row.submissionCode}`}
                                title="Menu aksi"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  const rect =
                                    e.currentTarget.getBoundingClientRect()
                                  setRowActionMenu((prev) =>
                                    prev?.row.id === row.id
                                      ? null
                                      : {
                                          row,
                                          top: Math.min(
                                            window.innerHeight - 110,
                                            rect.bottom + 6,
                                          ),
                                          right: Math.max(
                                            12,
                                            window.innerWidth - rect.right,
                                          ),
                                        },
                                  )
                                }}
                                className={cn(
                                  'cs-pressable flex size-7 shrink-0 items-center justify-center rounded-full transition-colors',
                                  rowActionMenu?.row.id === row.id
                                    ? 'bg-zinc-900 text-white'
                                    : 'text-zinc-400 hover:bg-black/[0.06] hover:text-zinc-900',
                                )}
                              >
                                <MoreVerticalIcon className="size-4 stroke-[2]" />
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )
                })()
              )}
            </div>
          </section>

          {/* PANEL 2 (RIGHT BY DEFAULT / CENTER WHEN DISCUSSION OPEN):
              Full-Height 9:16 Real Media & Live Annotation Preview OR Clean Empty Metric Panel */}
          {selectedRow ? (
            <CreatorSpaceLiquidStage
              submission={selectedRow}
              revisions={detail?.revisions ?? []}
              activeRevision={activeRevision}
              detailLoading={detailLoading}
              detailError={detailError}
              onRetryDetail={() =>
                void loadDetail(
                  selectedRow.id,
                  selectedRow.revision,
                  undefined,
                  true,
                )
              }
              allowAnnotate={
                !!activeRevision &&
                activeRevision.sequence === selectedRow.latestSequence
              }
              discussionOpen={discussionOpen}
              unreadCount={getSubmissionUnreadCount(selectedRow)}
              variant="desktop"
              onSelectRevision={setActiveRevisionId}
              onOpenDiscussion={() => setDiscussionOpen(true)}
              onCloseStage={() => {
                onSelectedIdChange(null)
                setDiscussionOpen(false)
              }}
              onAttachFrameToChat={(attachment) => {
                setDiscussionOpen(true)
                setPendingFrameAttachment(attachment)
              }}
            />
          ) : (
            <section
              aria-label="Panel preview kosong (area metric)"
              className="cs-liquid-card relative z-10 ml-3.5 flex h-full w-[288px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-[30px] border border-white/80 transition-[width] duration-300 select-none lg:w-[324px] xl:ml-4 xl:w-[344px] 2xl:ml-5 2xl:w-[420px]"
            >
              <p className="text-[13.5px] font-medium text-zinc-400">
                Belum ada konten dipilih
              </p>
              <p className="mt-1 px-6 text-center text-[11.5px] text-zinc-400/75">
                Area ini nantinya diisi metric · Klik baris di kiri untuk membuka
                preview
              </p>
            </section>
          )}

          {/* PANEL 3 (SMOOTH 460ms RIGHT-EDGE SLIDE-IN & SLIDE-OUT): Liquid Glass Discussion Panel */}
          <div
            aria-hidden={!threePanelActive}
            inert={!threePanelActive ? true : undefined}
            style={{
              transition:
                'width 460ms cubic-bezier(0.32, 0.72, 0, 1), margin-left 460ms cubic-bezier(0.32, 0.72, 0, 1), opacity 300ms cubic-bezier(0.23, 1, 0.32, 1)',
            }}
            className={cn(
              'relative z-20 flex h-full shrink-0 will-change-[width,margin-left,opacity] motion-reduce:transition-none',
              threePanelActive
                ? 'ml-3.5 w-[316px] opacity-100 lg:w-[344px] xl:ml-4 xl:w-[372px] 2xl:ml-5 2xl:w-[412px]'
                : 'pointer-events-none ml-0 w-0 opacity-0',
            )}
          >
            <section
              aria-label={
                panelSubmission
                  ? `Panel diskusi ${panelSubmission.submissionCode}`
                  : 'Panel diskusi'
              }
              style={{
                background:
                  'linear-gradient(180deg, rgba(255, 255, 255, 0.97) 0%, rgba(252, 252, 253, 0.99) 54%, #ffffff 100%)',
                boxShadow:
                  'inset 0 1px 0 rgba(255, 255, 255, 1), 0 18px 44px -10px rgba(15, 23, 42, 0.10)',
                transform: threePanelActive
                  ? 'translate3d(0, 0, 0)'
                  : 'translate3d(32px, 0, 0)',
                transition: 'transform 460ms cubic-bezier(0.32, 0.72, 0, 1)',
              }}
              className="cs-liquid-sheet relative z-20 flex h-full w-[316px] shrink-0 flex-col overflow-hidden rounded-[30px] border border-black/[0.06] text-zinc-900 will-change-transform motion-reduce:transition-none lg:w-[344px] xl:w-[372px] 2xl:w-[412px]"
            >
              {panelSubmission && (
                <CreatorSpaceLiquidDiscussion
                  mode={mode}
                  submission={panelSubmission}
                  detail={panelDetail}
                  revision={panelRevision}
                  active={threePanelActive}
                  mobile={false}
                  realtimeVersion={realtimeVersion}
                  externalPendingAttachment={pendingFrameAttachment}
                  onConsumeExternalAttachment={() =>
                    setPendingFrameAttachment(null)
                  }
                  onSelectRevision={setActiveRevisionId}
                  onClose={() => setDiscussionOpen(false)}
                  onDiscussionRead={onDiscussionRead}
                  onSubmissionMutated={onSubmissionMutated}
                />
              )}
            </section>
          </div>
        </div>
      )}

      {/* Floating Root-Level `⋮` Row Action Menu (`Edit` for Creator + `Riwayat` for all) */}
      {rowActionMenu &&
        renderBodyPortal(
          <div
            ref={rowActionMenuRef}
            role="menu"
            aria-label="Menu aksi kiriman"
            style={{
              top: `${rowActionMenu.top}px`,
              right: `${rowActionMenu.right}px`,
              transformOrigin: 'top right',
            }}
            className="cs-msg-live fixed z-50 flex w-44 flex-col gap-0.5 rounded-2xl border border-black/[0.08] bg-white/96 p-1.5 shadow-[0_18px_44px_rgba(15,23,42,0.14)] backdrop-blur-2xl"
          >
            {mode === 'creator' && onEdit && (
              <button
                type="button"
                role="menuitem"
                disabled={rowActionMenu.row.status === 'approved'}
                aria-disabled={rowActionMenu.row.status === 'approved'}
                onClick={() => {
                  if (rowActionMenu.row.status === 'approved') return
                  const target = rowActionMenu.row
                  setRowActionMenu(null)
                  onEdit(target)
                }}
                className={cn(
                  'cs-pressable flex items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-semibold',
                  rowActionMenu.row.status === 'approved'
                    ? 'cursor-not-allowed text-zinc-300'
                    : 'text-zinc-800 hover:bg-zinc-900/[0.05] hover:text-zinc-950',
                )}
              >
                <PencilIcon className="size-3.5 shrink-0 text-zinc-400" />
                <span>Edit</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const id = rowActionMenu.row.id
                setRowActionMenu(null)
                onHistory(id)
              }}
              className="cs-pressable flex items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-semibold text-zinc-800 hover:bg-zinc-900/[0.05] hover:text-zinc-950"
            >
              <HistoryIcon className="size-3.5 shrink-0 text-zinc-500" />
              <span>Riwayat</span>
            </button>
          </div>,
        )}
    </div>
  )
}
