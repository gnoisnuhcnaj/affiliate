'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  AlertCircleIcon,
  ArrowUpIcon,
  CheckCircle2Icon,
  ClockIcon,
  CornerUpLeftIcon,
  ImagePlusIcon,
  Link2Icon,
  LoaderCircleIcon,
  PlusIcon,
  RotateCcwIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useCurrentUser } from '@/hooks/use-current-user'
import { hasPagePermission } from '@/lib/pages'
import { businessDayKey } from '@/lib/day-window'
import {
  changedCreatorMediaLinks,
  parseCreatorSpaceMediaLinks,
} from '@/lib/creator-space-media-links'
import { useCreatorLinkValidation } from '@/hooks/use-creator-link-validation'
import {
  discussionAttachmentShortLabel,
  discussionClock,
  discussionDate,
  isGalleryDiscussionAttachment,
  type CreatorSpaceStatus,
  type CreatorSpaceSubmissionView,
  type DiscussionFrameAttachment,
  type DiscussionMessage,
  type DiscussionReply,
  type DiscussionStatusEvent,
} from '@/lib/creator-space-types'
import { uploadVideoMultipart } from './video-upload-client'
import { CreatorSpaceSwipeReply } from './creator-space-swipe-reply'
import { notifyCreatorSpaceUnreadSync } from './creator-space-sidebar-inbox'
import {
  DiscussionAttachmentLightbox,
  DiscussionFrameAttachmentCard,
  type CreatorSpaceRevisionDetail,
} from './creator-space-liquid-stage'

export interface CreatorSpaceReviewEventSummary {
  messageId: string | null
  id: string
  revisionId: string
  decision: string
  reason: string | null
  reviewerName: string
  occurredAt: string
}

export interface CreatorSpaceSubmissionDetail {
  revisions: CreatorSpaceRevisionDetail[]
  reviews: CreatorSpaceReviewEventSummary[]
}

type ComposerActionMode = 'approve' | 'revisi' | 'review' | null

const STAFF_QUICK_REPLIES = [
  'Hook 3 detik pertama sudah kuat dan engaging.',
  'Pencahayaan & framing produk sudah sesuai brief brand.',
  'Mohon pastikan teks CTA tidak tertutup area caption TikTok bawah.',
  'Tolong perjelas close-up tekstur produk minimal 2 detik.',
] as const

const CREATOR_QUICK_REPLIES = [
  'Siap kak, segera aku revisi dan upload versi terbarunya ya!',
  'Versi terbaru sudah aku sesuaikan sesuai catatan review ya kak.',
  'Kak, untuk bagian akhir apakah pakai CTA keranjang kuning?',
] as const

export const DISCUSSION_GALLERY_MAX_PHOTO_BYTES = 10 * 1024 * 1024
export const DISCUSSION_GALLERY_MAX_VIDEO_BYTES = 100 * 1024 * 1024

const GALLERY_MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
}

export function resolveDiscussionGalleryFile(
  file: File,
):
  | { ok: true; kind: 'photo' | 'video'; normalizedFile: File }
  | { ok: false; error: string } {
  const rawMime = file.type.trim().toLowerCase()
  const ext = file.name.split('.').pop()?.trim().toLowerCase() ?? ''
  const mime = rawMime || GALLERY_MIME_BY_EXTENSION[ext] || ''

  if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') {
    if (file.size <= 0) return { ok: false, error: 'File foto kosong.' }
    if (file.size > DISCUSSION_GALLERY_MAX_PHOTO_BYTES) {
      return { ok: false, error: 'Ukuran foto maksimal 10 MB.' }
    }
    const normalizedFile =
      file.type === mime ? file : new File([file], file.name, { type: mime })
    return { ok: true, kind: 'photo', normalizedFile }
  }

  if (
    mime === 'video/mp4' ||
    mime === 'video/quicktime' ||
    mime === 'video/webm'
  ) {
    if (file.size <= 0) return { ok: false, error: 'File video kosong.' }
    if (file.size > DISCUSSION_GALLERY_MAX_VIDEO_BYTES) {
      return { ok: false, error: 'Ukuran video maksimal 100 MB.' }
    }
    const normalizedFile =
      file.type === mime ? file : new File([file], file.name, { type: mime })
    return { ok: true, kind: 'video', normalizedFile }
  }

  return {
    ok: false,
    error:
      'Format belum didukung. Gunakan foto (JPG, PNG, WebP) atau video (MP4, MOV, WebM).',
  }
}

function uploadDiscussionPhotoWithProgress(
  file: File,
  endpoint: string,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
): Promise<{ key: string; mediaKind: 'photo' }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Upload dibatalkan', 'AbortError'))
      return
    }
    const xhr = new XMLHttpRequest()
    xhr.open('POST', endpoint)
    const onAbort = () => xhr.abort()
    signal.addEventListener('abort', onAbort, { once: true })

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)))
      }
    }
    xhr.onload = () => {
      signal.removeEventListener('abort', onAbort)
      let payload: { key?: string; mediaKind?: 'photo'; error?: string } = {}
      try {
        payload = JSON.parse(xhr.responseText || '{}') as typeof payload
      } catch {
        /* ignore non-json error bodies */
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload.key) {
        resolve({ key: payload.key, mediaKind: 'photo' })
        return
      }
      reject(new Error(payload.error ?? `Gagal mengunggah foto (${xhr.status})`))
    }
    xhr.onerror = () => {
      signal.removeEventListener('abort', onAbort)
      reject(new Error('Koneksi terputus saat mengunggah foto'))
    }
    xhr.onabort = () => {
      signal.removeEventListener('abort', onAbort)
      reject(new DOMException('Upload dibatalkan', 'AbortError'))
    }

    const form = new FormData()
    form.append('file', file)
    xhr.send(form)
  })
}

export function compactLiquidStatusLabel(status: CreatorSpaceStatus): string {
  if (status === 'approved') return 'approve'
  if (status === 'rejected') return 'revise'
  return 'review'
}

export function liquidStatusBadgeTone(status: CreatorSpaceStatus): string {
  if (status === 'approved') {
    return 'border-emerald-500/22 bg-emerald-500/10 text-emerald-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]'
  }
  if (status === 'rejected') {
    return 'border-rose-500/22 bg-rose-500/10 text-rose-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]'
  }
  return 'border-blue-500/22 bg-blue-500/10 text-blue-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]'
}

export function LiquidBubbleAvatar({
  name,
  size = 'md',
}: {
  name: string
  size?: 'sm' | 'md'
}) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'

  return (
    <span
      aria-hidden="true"
      className={cn(
        'cs-bubble-avatar inline-flex shrink-0 items-center justify-center rounded-full border border-white/85 font-bold tracking-tight text-[#234779] shadow-2xs select-none',
        size === 'sm' ? 'size-6 text-[9.5px]' : 'size-7.5 text-[10.5px]',
      )}
    >
      {initials}
    </span>
  )
}

const SHORT_WIB_DATE_FMT = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'short',
})
const shortDateCache = new Map<string, string>()

function shortDateFromIso(iso: string): string {
  const cached = shortDateCache.get(iso)
  if (cached !== undefined) return cached
  try {
    const formatted = SHORT_WIB_DATE_FMT.format(new Date(iso))
    if (shortDateCache.size > 600) shortDateCache.clear()
    shortDateCache.set(iso, formatted)
    return formatted
  } catch {
    return discussionDate(iso)
  }
}

function hasTimelineTimeBreak(
  prevIso: string | undefined,
  currIso: string,
): boolean {
  if (!prevIso) return true
  if (businessDayKey(prevIso) !== businessDayKey(currIso)) return true
  const diffMs = Math.abs(Date.parse(currIso) - Date.parse(prevIso))
  return Number.isFinite(diffMs) && diffMs >= 15 * 60 * 1000
}

function stripStatusPrefix(
  body: string,
  statusEvent: DiscussionStatusEvent | null,
): string {
  if (!statusEvent) return body
  if (statusEvent.status === 'approved' || statusEvent.status === 'rejected') {
    if (statusEvent.reason !== null && statusEvent.reason !== undefined) {
      return statusEvent.reason
    }
    return body.replace(/^(Approve|Need Revise|Reject)\n?/i, '').trim()
  }
  return body.replace(/^Need Review\n?/i, '').trim()
}

/* Mobile Bottom-Sheet Drag Physics (Emil Kowalski rubberband + momentum) */
function rubberband(distance: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0 || distance <= 0) return 0
  return (
    (distance * dimension * constant) / (dimension + constant * distance)
  )
}

function projectMomentum(
  initialVelocityPxPerSec: number,
  decelerationRate = 0.992,
): number {
  return (
    ((initialVelocityPxPerSec / 1000) * decelerationRate) /
    (1 - decelerationRate)
  )
}

export interface SheetDragHandlers {
  isDragging: boolean
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void
}

export function useLiquidSheetDrag({
  sheetRef,
  onDismiss,
  onTapHandle,
}: {
  sheetRef: React.RefObject<HTMLElement | null>
  onDismiss: () => void
  onTapHandle?: () => void
}): SheetDragHandlers {
  const [isDragging, setIsDragging] = useState(false)
  const pointerIdRef = useRef<number | null>(null)
  const startYRef = useRef(0)
  const sheetHeightRef = useRef(520)
  const movedRef = useRef(false)
  const samplesRef = useRef<{ y: number; t: number }[]>([])

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (pointerIdRef.current !== null) return
    if (event.button !== 0) return
    pointerIdRef.current = event.pointerId
    startYRef.current = event.clientY
    sheetHeightRef.current = sheetRef.current?.offsetHeight || 520
    movedRef.current = false
    samplesRef.current = [{ y: event.clientY, t: performance.now() }]
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* ignore synthetic pointer */
    }
  }, [sheetRef])

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (pointerIdRef.current !== event.pointerId) return
      const delta = event.clientY - startYRef.current
      if (!movedRef.current && Math.abs(delta) < 6) return
      if (!movedRef.current) {
        movedRef.current = true
        setIsDragging(true)
      }

      const now = performance.now()
      samplesRef.current.push({ y: event.clientY, t: now })
      while (
        samplesRef.current.length > 6 &&
        now - samplesRef.current[0].t > 100
      ) {
        samplesRef.current.shift()
      }

      const el = sheetRef.current
      if (!el) return
      const visualOffset =
        delta < 0 ? -rubberband(Math.abs(delta), sheetHeightRef.current, 0.42) : delta

      el.style.transition = 'none'
      el.style.transform = `translate3d(0, ${visualOffset}px, 0)`
    },
    [sheetRef],
  )

  const finishGesture = useCallback(
    (event: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
      if (pointerIdRef.current !== event.pointerId) return
      pointerIdRef.current = null
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }

      const el = sheetRef.current
      if (!movedRef.current) {
        setIsDragging(false)
        if (!cancelled) onTapHandle?.()
        return
      }

      setIsDragging(false)
      const samples = samplesRef.current
      const first = samples[0]
      const last = samples[samples.length - 1]
      const dt = last && first ? Math.max(1, last.t - first.t) : 16
      const velocityPxPerSec =
        last && first ? ((last.y - first.y) / dt) * 1000 : 0
      const currentOffset = event.clientY - startYRef.current
      const projected = currentOffset + projectMomentum(velocityPxPerSec, 0.992)

      if (!cancelled && (velocityPxPerSec > 850 || projected > 130)) {
        if (el) {
          el.style.transition = ''
          el.style.transform = ''
        }
        onDismiss()
        return
      }

      if (el) {
        el.style.transition = 'transform 440ms cubic-bezier(0.32, 0.72, 0, 1)'
        el.style.transform = 'translate3d(0, 0px, 0)'
      }
    },
    [onDismiss, onTapHandle, sheetRef],
  )

  return {
    isDragging,
    onPointerDown,
    onPointerMove,
    onPointerUp: (e) => finishGesture(e, false),
    onPointerCancel: (e) => finishGesture(e, true),
  }
}

export function CurvedChevronHandle({
  flattened = false,
  handlers,
}: {
  flattened?: boolean
  handlers: SheetDragHandlers
}) {
  const { isDragging: _dragging, ...domHandlers } = handlers
  void _dragging
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Geser ke bawah atau klik untuk menutup drawer diskusi"
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          domHandlers.onPointerUp({
            pointerId: -1,
            clientY: 0,
            button: 0,
            currentTarget: event.currentTarget,
          } as unknown as ReactPointerEvent<HTMLElement>)
        }
      }}
      {...domHandlers}
      className="group flex w-full shrink-0 cursor-grab touch-none items-center justify-center pt-2.5 pb-1 select-none active:cursor-grabbing"
    >
      <svg
        width="34"
        height="12"
        viewBox="0 0 34 12"
        fill="none"
        aria-hidden="true"
        className="text-slate-500/65 transition-opacity duration-150 group-hover:text-slate-800/90"
      >
        <path
          d={flattened ? 'M5 6 Q17 6.5 29 6' : 'M5 4.2 Q17 9.4 29 4.2'}
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
    </div>
  )
}

export function CreatorSpaceLiquidDiscussion({
  mode,
  submission,
  detail,
  revision,
  active,
  mobile = false,
  realtimeVersion,
  externalPendingAttachment,
  onConsumeExternalAttachment,
  onSelectRevision,
  onClose,
  onDiscussionRead,
  onSubmissionMutated,
  dragHandlers,
}: {
  mode: 'staff' | 'creator'
  submission: CreatorSpaceSubmissionView
  detail: CreatorSpaceSubmissionDetail | null
  revision: CreatorSpaceRevisionDetail | null
  active: boolean
  mobile?: boolean
  realtimeVersion: number
  externalPendingAttachment?: DiscussionFrameAttachment | null
  onConsumeExternalAttachment?: () => void
  onSelectRevision?: (revisionId: string) => void
  onClose: () => void
  onDiscussionRead?: () => void
  onSubmissionMutated: () => void
  dragHandlers?: SheetDragHandlers
}) {
  const { user } = useCurrentUser({ enabled: mode === 'staff' })
  const reduceMotion = useReducedMotion()
  const base =
    mode === 'staff'
      ? '/api/creator-space/review'
      : '/api/creator-space/submissions'

  const canSend =
    mode === 'creator' ||
    (!!user && hasPagePermission(user, '/creator-space', 'edit'))

  const isLatestRevision =
    !!revision && revision.sequence === submission.latestSequence
  const nextRevisionSeq = submission.latestSequence + 1

  const canReviewerDecide =
    mode === 'staff' &&
    canSend &&
    isLatestRevision &&
    submission.status === 'need_review'
  const canCreatorSubmitReviewLink =
    mode === 'creator' &&
    isLatestRevision &&
    submission.status === 'rejected'

  // Messages & Pagination State
  const [messages, setMessages] = useState<DiscussionMessage[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [hasNewMessages, setHasNewMessages] = useState(false)
  const [jumping, setJumping] = useState(false)
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const [lightboxAttachment, setLightboxAttachment] =
    useState<DiscussionFrameAttachment | null>(null)

  // Morphing Composer State
  const [composerFocused, setComposerFocused] = useState(false)
  const [actionMode, setActionMode] = useState<ComposerActionMode>(null)
  const [draft, setDraft] = useState('')
  const [replyTarget, setReplyTarget] = useState<DiscussionReply | null>(null)
  const [pendingAttachment, setPendingAttachment] =
    useState<DiscussionFrameAttachment | null>(null)
  const [uploadingMedia, setUploadingMedia] = useState<{
    name: string
    kind: 'photo' | 'video'
    progress: number
    previewUrl: string
  } | null>(null)
  const [pendingMediaPreview, setPendingMediaPreview] = useState<{
    key: string
    url: string
    fileName: string
  } | null>(null)
  const [quickOpen, setQuickOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [composerHeightPx, setComposerHeightPx] = useState(76)

  // Creator Inline Revision Link State
  const [revisionLinks, setRevisionLinks] = useState<string[]>([''])
  const [linkAttempted, setLinkAttempted] = useState(false)

  const timelineRef = useRef<HTMLDivElement>(null)
  const composerRootRef = useRef<HTMLDivElement>(null)
  const prevComposerHeightRef = useRef(76)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const firstLinkInputRef = useRef<HTMLInputElement>(null)
  const mediaInputRef = useRef<HTMLInputElement>(null)
  const uploadAbortRef = useRef<AbortController | null>(null)
  const pendingUploadedMetaRef = useRef<{
    key: string
    submissionId: string
    url: string
  } | null>(null)
  const activeObjectUrlsRef = useRef<Set<string>>(new Set())
  const activeSubmissionIdRef = useRef(submission.id)

  const mountedRef = useRef(true)
  const messagesLoadedRef = useRef(false)
  const messageRequestVersionRef = useRef(0)
  const knownMessagesRef = useRef(new Set<string>())
  const stickToBottomRef = useRef(false)
  const prependAnchorRef = useRef<{ height: number; top: number } | null>(null)
  const jumpTargetRef = useRef<{ id: string; behavior: ScrollBehavior } | null>(
    null,
  )
  const acknowledgedMessageRef = useRef<string | null>(null)
  const sendInFlightRef = useRef(false)
  const sendAttemptRef = useRef<{
    id: string
    key: string
  } | null>(null)
  const reviewAttemptRef = useRef<{
    id: string
    key: string
  } | null>(null)

  useEffect(() => {
    activeSubmissionIdRef.current = submission.id
  }, [submission.id])

  const revokeTrackedObjectUrl = useCallback((url: string | null | undefined) => {
    if (!url) return
    if (activeObjectUrlsRef.current.has(url)) {
      activeObjectUrlsRef.current.delete(url)
      URL.revokeObjectURL(url)
    }
  }, [])

  const discardStagedUploadKey = useCallback(
    (key: string | null | undefined, targetSubmissionId: string) => {
      if (!key) return
      void fetch(`${base}/${targetSubmissionId}/uploads?action=discard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      }).catch(() => {})
    },
    [base],
  )

  const clearPendingUploadedMedia = useCallback(
    (shouldDiscardServer: boolean) => {
      const prev = pendingUploadedMetaRef.current
      pendingUploadedMetaRef.current = null
      if (prev) {
        if (shouldDiscardServer) {
          discardStagedUploadKey(prev.key, prev.submissionId)
        }
        revokeTrackedObjectUrl(prev.url)
      }
      setPendingMediaPreview(null)
    },
    [discardStagedUploadKey, revokeTrackedObjectUrl],
  )

  const cancelInFlightUpload = useCallback(() => {
    uploadAbortRef.current?.abort()
    uploadAbortRef.current = null
    setUploadingMedia((curr) => {
      if (curr) revokeTrackedObjectUrl(curr.previewUrl)
      return null
    })
  }, [revokeTrackedObjectUrl])

  useEffect(() => {
    mountedRef.current = true
    const trackedUrls = activeObjectUrlsRef.current
    return () => {
      mountedRef.current = false
      uploadAbortRef.current?.abort()
      const unsent = pendingUploadedMetaRef.current
      pendingUploadedMetaRef.current = null
      if (unsent) {
        discardStagedUploadKey(unsent.key, unsent.submissionId)
      }
      for (const url of trackedUrls) {
        URL.revokeObjectURL(url)
      }
      trackedUrls.clear()
    }
  }, [discardStagedUploadKey])

  // Receive frame attachment captured from the 9:16 Video/Media Stage
  useEffect(() => {
    if (!externalPendingAttachment) return
    cancelInFlightUpload()
    clearPendingUploadedMedia(true)
    setPendingAttachment(externalPendingAttachment)
    setComposerFocused(true)
    onConsumeExternalAttachment?.()
    requestAnimationFrame(() =>
      textareaRef.current?.focus({ preventScroll: true }),
    )
  }, [
    cancelInFlightUpload,
    clearPendingUploadedMedia,
    externalPendingAttachment,
    onConsumeExternalAttachment,
  ])

  // Reset per-revision message window when switching submission or revision
  useEffect(() => {
    setMessages([])
    setCursor(null)
    setHasNewMessages(false)
    messagesLoadedRef.current = false
    knownMessagesRef.current = new Set()
    acknowledgedMessageRef.current = null
    setReplyTarget(null)
    cancelInFlightUpload()
    clearPendingUploadedMedia(true)
    setPendingAttachment(null)
  }, [
    cancelInFlightUpload,
    clearPendingUploadedMedia,
    revision?.id,
    submission.id,
  ])

  // Reset action mode when switching submission
  useEffect(() => {
    setActionMode(null)
    setLinkAttempted(false)
    setRevisionLinks(submission.mediaLinks ?? [submission.driveUrl])
  }, [submission.id, submission.driveUrl, submission.mediaLinks])

  useEffect(() => {
    if (!isLatestRevision) {
      setComposerFocused(false)
      setQuickOpen(false)
      setActionMode(null)
      setReplyTarget(null)
      cancelInFlightUpload()
      clearPendingUploadedMedia(true)
      setPendingAttachment(null)
      textareaRef.current?.blur()
    }
  }, [cancelInFlightUpload, clearPendingUploadedMedia, isLatestRevision])

  useEffect(() => {
    if (
      (actionMode === 'approve' || actionMode === 'revisi') &&
      !canReviewerDecide
    ) {
      setActionMode(null)
    }
    if (actionMode === 'review' && !canCreatorSubmitReviewLink) {
      setActionMode(null)
      setLinkAttempted(false)
    }
  }, [actionMode, canCreatorSubmitReviewLink, canReviewerDecide])

  // Guard against accidental switching while a draft / reply / attachment is open
  useEffect(() => {
    const guard = (event: Event) => {
      if (!(event instanceof CustomEvent)) return
      const target = event.detail as {
        submissionId?: string
        revisionId?: string
      }
      if (
        (draft.trim() ||
          replyTarget ||
          pendingAttachment ||
          uploadingMedia ||
          sending) &&
        (target.submissionId !== submission.id ||
          (target.revisionId && target.revisionId !== revision?.id))
      ) {
        event.preventDefault()
        toast.info(
          'Draft diskusi masih terbuka. Selesaikan atau kosongkan draft sebelum membuka diskusi lain.',
        )
      }
    }
    window.addEventListener('creator-space-before-discussion-open', guard)
    return () =>
      window.removeEventListener('creator-space-before-discussion-open', guard)
  }, [
    draft,
    pendingAttachment,
    replyTarget,
    revision?.id,
    sending,
    submission.id,
    uploadingMedia,
  ])

  const revisionId = revision?.id ?? null

  const loadMessages = useCallback(
    async (older?: string, signal?: AbortSignal) => {
      if (!revisionId) return
      const version = ++messageRequestVersionRef.current
      try {
        const response = await fetch(
          `${base}/${submission.id}/messages?revisionId=${encodeURIComponent(revisionId)}${older ? `&cursor=${encodeURIComponent(older)}` : ''}`,
          { signal },
        )
        if (!response.ok) throw new Error('failed')
        const page: { messages: DiscussionMessage[]; nextCursor: string | null } =
          await response.json()
        if (
          !mountedRef.current ||
          signal?.aborted ||
          version !== messageRequestVersionRef.current
        ) {
          return
        }

        if (
          !older &&
          messagesLoadedRef.current &&
          page.messages.length &&
          !page.messages.some((m) => knownMessagesRef.current.has(m.id))
        ) {
          let next = page.nextCursor
          const visited = new Set<string>()
          while (next && !visited.has(next)) {
            visited.add(next)
            const prevRes = await fetch(
              `${base}/${submission.id}/messages?revisionId=${encodeURIComponent(revisionId)}&cursor=${encodeURIComponent(next)}`,
              { signal },
            )
            if (!prevRes.ok) throw new Error('failed')
            const olderPage: {
              messages: DiscussionMessage[]
              nextCursor: string | null
            } = await prevRes.json()
            if (
              !mountedRef.current ||
              signal?.aborted ||
              version !== messageRequestVersionRef.current
            ) {
              return
            }
            page.messages.unshift(...olderPage.messages)
            next = olderPage.nextCursor
            if (
              olderPage.messages.some((m) => knownMessagesRef.current.has(m.id))
            ) {
              break
            }
          }
        }

        if (older && timelineRef.current) {
          prependAnchorRef.current = {
            height: timelineRef.current.scrollHeight,
            top: timelineRef.current.scrollTop,
          }
        }
        const firstLoad = !messagesLoadedRef.current
        const viewport = timelineRef.current
        const added = page.messages.some(
          (m) => !knownMessagesRef.current.has(m.id),
        )
        if (!older && added) {
          stickToBottomRef.current =
            firstLoad ||
            (!!viewport &&
              viewport.scrollHeight -
                viewport.scrollTop -
                viewport.clientHeight <
                90)
          if (!stickToBottomRef.current) setHasNewMessages(true)
        }
        page.messages.forEach((m) => knownMessagesRef.current.add(m.id))
        setMessages((before) =>
          older
            ? [
                ...page.messages,
                ...before.filter(
                  (item) => !page.messages.some((m) => m.id === item.id),
                ),
              ]
            : [
                ...before.filter(
                  (item) => !page.messages.some((m) => m.id === item.id),
                ),
                ...page.messages,
              ].sort(
                (a, b) =>
                  (a.ordinal ?? 0) - (b.ordinal ?? 0) ||
                  a.createdAt.localeCompare(b.createdAt) ||
                  a.id.localeCompare(b.id),
              ),
        )
        setCursor((before) => (older || firstLoad ? page.nextCursor : before))
        messagesLoadedRef.current = true
      } catch {
        if (
          mountedRef.current &&
          !signal?.aborted &&
          !messagesLoadedRef.current
        ) {
          toast.error(
            'Diskusi tidak dapat dibaca. Coba buka ulang Diskusi.',
            { id: `discussion-load:${submission.id}:${revisionId}` },
          )
        }
      }
    },
    [base, revisionId, submission.id],
  )

  useEffect(() => {
    if (!active || !revisionId) return
    const controller = new AbortController()
    void loadMessages(undefined, controller.signal)
    const onFocus = () => void loadMessages(undefined, controller.signal)
    window.addEventListener('focus', onFocus)
    return () => {
      controller.abort()
      window.removeEventListener('focus', onFocus)
    }
  }, [active, loadMessages, realtimeVersion, revisionId, submission.revision])

  useLayoutEffect(() => {
    const viewport = timelineRef.current
    const anchor = prependAnchorRef.current
    if (viewport && stickToBottomRef.current && !anchor) {
      viewport.scrollTop = viewport.scrollHeight
      stickToBottomRef.current = false
    }
    if (!viewport || !anchor) return
    viewport.scrollTop = anchor.top + viewport.scrollHeight - anchor.height
    prependAnchorRef.current = null
  }, [messages])

  useEffect(() => {
    if (!active) return
    const el = timelineRef.current
    if (!el) return
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 180) {
      el.scrollTop = el.scrollHeight
    }
  }, [active, revision?.id])

  // Visibility-based Read Receipt (`POST .../messages/read`)
  const readCallbackRef = useRef(onDiscussionRead)
  useEffect(() => {
    readCallbackRef.current = onDiscussionRead
  }, [onDiscussionRead])

  useEffect(() => {
    const viewport = timelineRef.current
    const newest = messages.at(-1)
    if (
      !viewport ||
      !revisionId ||
      !newest ||
      jumping ||
      acknowledgedMessageRef.current === newest.id
    ) {
      return
    }
    const controller = new AbortController()
    let acknowledged = false
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const isVisible = () => {
      if (
        !active ||
        document.visibilityState !== 'visible' ||
        !document.hasFocus()
      ) {
        return false
      }
      const node = [
        ...viewport.querySelectorAll<HTMLElement>('[data-message-id]'),
      ].find((item) => item.dataset.messageId === newest.id)
      const bounds = viewport.getBoundingClientRect()
      const msgBounds = node?.getBoundingClientRect()
      return (
        !!msgBounds &&
        bounds.height > 0 &&
        bounds.width > 0 &&
        bounds.right > 0 &&
        bounds.left < window.innerWidth &&
        bounds.bottom > 0 &&
        bounds.top < window.innerHeight &&
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 48
      )
    }

    const check = () => {
      clearTimeout(timer)
      if (acknowledged || inFlight || !isVisible()) return
      timer = setTimeout(async () => {
        if (!isVisible()) return
        inFlight = true
        try {
          const res = await fetch(
            `${base}/${submission.id}/messages/read`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                revisionId,
                throughMessageId: newest.id,
              }),
              signal: controller.signal,
            },
          )
          if (res.ok && !controller.signal.aborted) {
            const result: { advanced?: boolean } | null = await res
              .json()
              .catch(() => null)
            acknowledged = true
            acknowledgedMessageRef.current = newest.id
            if (result?.advanced !== false) {
              if (readCallbackRef.current) {
                readCallbackRef.current()
              } else {
                notifyCreatorSpaceUnreadSync()
              }
            }
          }
        } catch {
          /* retry on next visibility/scroll event */
        } finally {
          inFlight = false
        }
      }, 280)
    }

    const observer = new ResizeObserver(check)
    observer.observe(viewport)
    viewport.addEventListener('scroll', check)
    window.addEventListener('focus', check)
    window.addEventListener('scroll', check, true)
    document.addEventListener('visibilitychange', check)
    check()

    return () => {
      clearTimeout(timer)
      controller.abort()
      observer.disconnect()
      viewport.removeEventListener('scroll', check)
      window.removeEventListener('focus', check)
      window.removeEventListener('scroll', check, true)
      document.removeEventListener('visibilitychange', check)
    }
  }, [active, base, jumping, messages, revisionId, submission.id])

  // Quote Jump (`jumpToMessage`)
  const revealMessage = useCallback((id: string, behavior: ScrollBehavior) => {
    const viewport = timelineRef.current
    const node = [
      ...(viewport?.querySelectorAll<HTMLElement>('[data-message-id]') ?? []),
    ].find((item) => item.dataset.messageId === id)
    if (!viewport || !node) return false
    viewport.scrollTo({
      top:
        viewport.scrollTop +
        node.getBoundingClientRect().top -
        viewport.getBoundingClientRect().top -
        viewport.clientHeight / 3,
      behavior,
    })
    node.focus({ preventScroll: true })
    setHighlightedId(id)
    window.setTimeout(
      () => setHighlightedId((curr) => (curr === id ? null : curr)),
      950,
    )
    return true
  }, [])

  useLayoutEffect(() => {
    const target = jumpTargetRef.current
    if (target && revealMessage(target.id, target.behavior)) {
      jumpTargetRef.current = null
    }
  }, [messages, revealMessage])

  const jumpToMessage = async (id: string, behavior: ScrollBehavior) => {
    if (!revision || jumping || revealMessage(id, behavior)) return
    setJumping(true)
    const version = ++messageRequestVersionRef.current
    let older = cursor
    const seen = new Set<string>()
    try {
      while (older && !seen.has(older)) {
        seen.add(older)
        const res = await fetch(
          `${base}/${submission.id}/messages?revisionId=${encodeURIComponent(revision.id)}&cursor=${encodeURIComponent(older)}`,
        )
        if (!res.ok) throw new Error('Pesan asal tidak dapat dimuat')
        const page: {
          messages: DiscussionMessage[]
          nextCursor: string | null
        } = await res.json()
        if (!mountedRef.current || version !== messageRequestVersionRef.current)
          return
        jumpTargetRef.current = { id, behavior }
        if (timelineRef.current) {
          prependAnchorRef.current = {
            height: timelineRef.current.scrollHeight,
            top: timelineRef.current.scrollTop,
          }
        }
        setMessages((before) => [
          ...page.messages,
          ...before.filter(
            (item) => !page.messages.some((m) => m.id === item.id),
          ),
        ])
        setCursor(page.nextCursor)
        if (page.messages.some((m) => m.id === id)) return
        older = page.nextCursor
      }
      jumpTargetRef.current = null
      toast.error('Pesan asal tidak ditemukan di versi ini')
    } catch (error) {
      jumpTargetRef.current = null
      if (mountedRef.current) {
        toast.error(
          error instanceof Error
            ? error.message
            : 'Pesan asal tidak dapat dimuat',
        )
      }
    } finally {
      if (mountedRef.current) setJumping(false)
    }
  }

  // Composer auto-resize & click-outside collapse
  useEffect(() => {
    const composerEl = composerRootRef.current
    if (!composerEl) return
    const observer = new ResizeObserver(() => {
      const nextH = Math.round(composerEl.getBoundingClientRect().height)
      if (nextH <= 0) return
      const delta = nextH - prevComposerHeightRef.current
      prevComposerHeightRef.current = nextH
      setComposerHeightPx(nextH)

      const scroller = timelineRef.current
      if (scroller && delta > 0) {
        const distFromBottom =
          scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
        if (distFromBottom < 140) {
          requestAnimationFrame(() => {
            scroller.scrollTop += delta
          })
        }
      }
    })
    observer.observe(composerEl)
    return () => observer.disconnect()
  }, [active, isLatestRevision])

  useEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    if (draft.length === 0) {
      ta.style.height = '24px'
      return
    }
    ta.style.height = '24px'
    ta.style.height = `${Math.min(104, Math.max(24, ta.scrollHeight))}px`
  }, [draft])

  useEffect(() => {
    const onPointerDownDoc = (event: PointerEvent) => {
      const target = event.target as Node
      if (!composerRootRef.current?.contains(target)) {
        setComposerFocused(false)
        setQuickOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDownDoc)
    return () => document.removeEventListener('pointerdown', onPointerDownDoc)
  }, [])

  // Creator Inline Revision Link Validation (Real `useCreatorLinkValidation`!)
  const previousCreatorLinks =
    mode === 'creator'
      ? (submission.mediaLinks ?? [submission.driveUrl])
      : undefined
  const changedSlides =
    actionMode === 'review' && previousCreatorLinks
      ? changedCreatorMediaLinks(revisionLinks, previousCreatorLinks)
      : undefined
  const revisionUnchanged =
    actionMode === 'review' &&
    !!previousCreatorLinks &&
    previousCreatorLinks.length === revisionLinks.length &&
    !changedSlides?.some(Boolean)

  const linkValidation = useCreatorLinkValidation(
    active && actionMode === 'review' && !sending ? revisionLinks : [],
    'auto',
    submission.id,
  )

  let revisionDriveParseError = ''
  if (actionMode === 'review') {
    try {
      parseCreatorSpaceMediaLinks('auto', revisionLinks)
    } catch (err) {
      revisionDriveParseError =
        err instanceof Error ? err.message : 'Link Google Drive tidak valid'
    }
  }

  const allRevisionLinksReady =
    actionMode === 'review' &&
    !revisionDriveParseError &&
    !revisionUnchanged &&
    linkValidation.allValid

  const hasTopTray =
    actionMode !== 'review' &&
    (uploadingMedia !== null ||
      pendingAttachment !== null ||
      replyTarget !== null)
  const composerExpanded =
    composerFocused ||
    draft.length > 0 ||
    hasTopTray ||
    actionMode !== null ||
    quickOpen

  const canSubmit =
    !sending &&
    uploadingMedia === null &&
    (actionMode === 'approve' ||
      (actionMode === 'review' && allRevisionLinksReady) ||
      (actionMode === 'revisi' &&
        (draft.trim().length > 0 || pendingAttachment !== null)) ||
      (actionMode === null &&
        (draft.trim().length > 0 || pendingAttachment !== null)))

  const handleGalleryFileSelected = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !revision || !canSend) return

    const check = resolveDiscussionGalleryFile(file)
    if (!check.ok) {
      toast.error(check.error)
      return
    }

    cancelInFlightUpload()
    clearPendingUploadedMedia(true)
    setPendingAttachment(null)
    setQuickOpen(false)
    setComposerFocused(true)

    const targetSubmissionId = submission.id
    const targetSequence = revision.sequence
    const previewUrl = URL.createObjectURL(check.normalizedFile)
    activeObjectUrlsRef.current.add(previewUrl)

    const controller = new AbortController()
    uploadAbortRef.current = controller
    setUploadingMedia({
      name: file.name,
      kind: check.kind,
      progress: 0,
      previewUrl,
    })

    const updateProgress = (percent: number) => {
      if (!mountedRef.current || controller.signal.aborted) return
      setUploadingMedia((curr) =>
        curr ? { ...curr, progress: Math.max(curr.progress, percent) } : null,
      )
    }

    try {
      let uploadedKey: string
      if (check.kind === 'photo') {
        const res = await uploadDiscussionPhotoWithProgress(
          check.normalizedFile,
          `${base}/${targetSubmissionId}/uploads`,
          updateProgress,
          controller.signal,
        )
        uploadedKey = res.key
      } else {
        uploadedKey = await uploadVideoMultipart(
          check.normalizedFile,
          {
            initiate: `${base}/${targetSubmissionId}/uploads?action=initiate`,
            complete: `${base}/${targetSubmissionId}/uploads?action=complete`,
            abort: `${base}/${targetSubmissionId}/uploads?action=abort`,
          },
          updateProgress,
          undefined,
          controller.signal,
        )
      }

      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        activeSubmissionIdRef.current !== targetSubmissionId
      ) {
        discardStagedUploadKey(uploadedKey, targetSubmissionId)
        revokeTrackedObjectUrl(previewUrl)
        return
      }

      uploadAbortRef.current = null
      setUploadingMedia(null)
      pendingUploadedMetaRef.current = {
        key: uploadedKey,
        submissionId: targetSubmissionId,
        url: previewUrl,
      }
      setPendingMediaPreview({
        key: uploadedKey,
        url: previewUrl,
        fileName: file.name,
      })
      setPendingAttachment({
        format: 'creator-space-attachment-v1',
        revisionSequence: targetSequence,
        mediaKind: check.kind,
        uploadedMediaKey: uploadedKey,
        attachmentOrigin: 'gallery',
        strokes: [],
        texts: [],
      })
      requestAnimationFrame(() =>
        textareaRef.current?.focus({ preventScroll: true }),
      )
    } catch (err) {
      revokeTrackedObjectUrl(previewUrl)
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null
      }
      if (mountedRef.current) {
        setUploadingMedia(null)
        const isAbort =
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        if (!isAbort) {
          toast.error(
            err instanceof Error ? err.message : 'Gagal mengunggah file media',
          )
        }
      }
    }
  }

  const handleSubmit = async () => {
    if (!canSend || sendInFlightRef.current || uploadingMedia || !revision) return
    const text = draft.trim()

    // 1. STAFF INLINE APPROVE OR REVISI (`PATCH /api/creator-space/review/[id]`)
    if (actionMode === 'approve' || actionMode === 'revisi') {
      const decision = actionMode === 'approve' ? 'approved' : 'rejected'
      if (decision === 'rejected' && !text && !pendingAttachment) {
        toast.info('Tulis alasan revisi atau lampirkan media/coretan terlebih dahulu.')
        textareaRef.current?.focus()
        return
      }
      const reason =
        decision === 'rejected'
          ? text ||
            (isGalleryDiscussionAttachment(pendingAttachment)
              ? 'Mohon cek lampiran referensi revisi berikut.'
              : 'Mohon cek catatan revisi pada area frame terlampir.')
          : text
      if (reason.length > 1980) {
        toast.error('Catatan review maksimal 1980 karakter.')
        return
      }

      const key = JSON.stringify({
        decision,
        reason,
        expectedRevision: submission.revision,
        attachment: pendingAttachment ?? null,
      })
      if (!reviewAttemptRef.current || reviewAttemptRef.current.key !== key) {
        reviewAttemptRef.current = { id: crypto.randomUUID(), key }
      }

      sendInFlightRef.current = true
      setSending(true)
      try {
        const res = await fetch(`/api/creator-space/review/${submission.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            decision,
            reason,
            expectedRevision: submission.revision,
            requestId: reviewAttemptRef.current.id,
            ...(pendingAttachment ? { attachment: pendingAttachment } : {}),
          }),
        })
        const data: { error?: string } = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(data.error ?? 'Gagal menyimpan keputusan review')
        }
        if (!mountedRef.current) return
        stickToBottomRef.current = true
        clearPendingUploadedMedia(false)
        setDraft('')
        setActionMode(null)
        setReplyTarget(null)
        setPendingAttachment(null)
        setComposerFocused(false)
        reviewAttemptRef.current = null
        await loadMessages()
        onSubmissionMutated()
        notifyCreatorSpaceUnreadSync()
      } catch (err) {
        if (mountedRef.current) {
          toast.error(
            err instanceof Error ? err.message : 'Review gagal dikirim',
          )
        }
      } finally {
        sendInFlightRef.current = false
        if (mountedRef.current) setSending(false)
      }
      return
    }

    // 2. CREATOR INLINE REVISION LINK SUBMISSION (`PATCH /api/creator-space/submissions/[id]`)
    if (actionMode === 'review') {
      setLinkAttempted(true)
      if (!allRevisionLinksReady) {
        firstLinkInputRef.current?.focus()
        return
      }
      sendInFlightRef.current = true
      setSending(true)
      try {
        const res = await fetch(
          `/api/creator-space/submissions/${submission.id}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              brand: submission.brand,
              mediaLinks: revisionLinks.map((l) => l.trim()),
              mediaFormat: 'auto',
              expectedRevision: submission.revision,
              mode: 'revise',
            }),
          },
        )
        const data: { error?: string } = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(data.error ?? 'Gagal mengirim link revisi')
        }
        if (!mountedRef.current) return
        toast.success(`Versi V${nextRevisionSeq} berhasil dikirim untuk direview`)
        setActionMode(null)
        setLinkAttempted(false)
        setComposerFocused(false)
        onSubmissionMutated()
        notifyCreatorSpaceUnreadSync()
      } catch (err) {
        if (mountedRef.current) {
          toast.error(
            err instanceof Error ? err.message : 'Gagal mengirim link revisi',
          )
        }
      } finally {
        sendInFlightRef.current = false
        if (mountedRef.current) setSending(false)
      }
      return
    }

    // 3. REGULAR DISCUSSION MESSAGE (+ OPTIONAL FRAME ATTACHMENT & REPLY)
    if (!text && !pendingAttachment) return
    if (text.length > 2000) {
      toast.error('Pesan maksimal 2000 karakter.')
      return
    }

    const msgKey = JSON.stringify({
      body: text,
      revisionId: revision.id,
      replyToMessageId: replyTarget?.id ?? null,
      attachment: pendingAttachment ?? null,
    })
    if (!sendAttemptRef.current || sendAttemptRef.current.key !== msgKey) {
      sendAttemptRef.current = { id: crypto.randomUUID(), key: msgKey }
    }

    sendInFlightRef.current = true
    setSending(true)
    try {
      const res = await fetch(`${base}/${submission.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          body: text,
          revisionId: revision.id,
          requestId: sendAttemptRef.current.id,
          replyToMessageId: replyTarget?.id ?? null,
          ...(pendingAttachment ? { attachment: pendingAttachment } : {}),
        }),
      })
      if (!res.ok) {
        const failure: { error?: string } = await res.json().catch(() => ({}))
        throw new Error(
          failure.error ??
            'Pesan belum terkonfirmasi. Teks tetap disimpan di form.',
        )
      }
      if (!mountedRef.current) return
      stickToBottomRef.current = true
      clearPendingUploadedMedia(false)
      setDraft('')
      setReplyTarget(null)
      setPendingAttachment(null)
      sendAttemptRef.current = null
      await loadMessages()
      notifyCreatorSpaceUnreadSync()
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          err instanceof Error
            ? err.message
            : 'Pesan belum terkonfirmasi. Coba kirim lagi.',
        )
      }
    } finally {
      sendInFlightRef.current = false
      if (mountedRef.current) setSending(false)
    }
  }

  // Build Unified Timeline for Active Revision
  const timeline = revision
    ? [
        ...(detail?.reviews
          .filter((item) => !item.messageId)
          .map((item) => ({
            id: `review:${item.id}`,
            messageId: null as string | null,
            statusEvent: (item.decision === 'approved' ||
            item.decision === 'rejected'
              ? { status: item.decision, reason: item.reason }
              : null) as DiscussionStatusEvent | null,
            attachment: null as DiscussionFrameAttachment | null,
            at: item.occurredAt,
            ordinal: 0,
            sequence:
              detail.revisions.find((r) => r.id === item.revisionId)
                ?.sequence ?? 0,
            replyTo: null as DiscussionReply | null,
            isOwn: mode === 'staff',
            authorKind: 'staff',
            authorName: item.reviewerName,
            body: item.reason ?? '',
          })) ?? []),
        ...messages.map((item) => ({
          id: item.id,
          messageId: item.id,
          statusEvent: item.statusEvent ?? null,
          attachment: item.attachment ?? null,
          at: item.createdAt,
          ordinal: item.ordinal ?? 0,
          sequence: item.sequence,
          replyTo: item.replyTo,
          isOwn: item.isOwn,
          authorKind: item.authorKind,
          authorName: item.authorName,
          body: item.body,
        })),
      ]
        .filter((item) => item.sequence === revision.sequence)
        .sort((a, b) =>
          a.ordinal && b.ordinal
            ? a.ordinal - b.ordinal ||
              a.at.localeCompare(b.at) ||
              a.id.localeCompare(b.id)
            : a.at.localeCompare(b.at) || a.id.localeCompare(b.id),
        )
    : []

  const quickReplies =
    mode === 'staff' ? STAFF_QUICK_REPLIES : CREATOR_QUICK_REPLIES
  const pendingAnnotationsCount = pendingAttachment
    ? pendingAttachment.strokes.length + pendingAttachment.texts.length
    : 0

  return (
    <>
      <div className="relative flex h-full w-full flex-col overflow-hidden text-zinc-900">
        {/* HEADER: Mobile Dead-Center Curved Drag Handle ONLY (info lives in white stage header above drawer!) OR Desktop Clean Header */}
        {mobile ? (
          <div className="relative z-20 flex shrink-0 items-center justify-center px-4 pt-2.5 pb-1">
            {dragHandlers && (
              <div className="w-24">
                <CurvedChevronHandle
                  flattened={dragHandlers.isDragging}
                  handlers={dragHandlers}
                />
              </div>
            )}
          </div>
        ) : (
          <header className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-black/[0.06] px-4 py-3.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-[16px] leading-tight font-bold tracking-[-0.02em] text-zinc-950">
                  {submission.submissionCode}
                </h2>
                <span
                  className={cn(
                    'inline-flex h-[19px] shrink-0 items-center rounded-full border px-2 text-[11px] leading-none font-semibold',
                    liquidStatusBadgeTone(submission.status),
                  )}
                >
                  {compactLiquidStatusLabel(submission.status)}
                </span>
                {revision && (
                  <span className="inline-flex h-[19px] shrink-0 items-center rounded-full bg-zinc-900/[0.06] px-2 text-[10.5px] leading-none font-semibold text-zinc-600">
                    V{revision.sequence}
                    {!isLatestRevision ? ' · Ditutup' : ''}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-[12px] leading-tight font-medium text-zinc-500">
                {mode === 'staff'
                  ? `${submission.creatorName} · ${submission.brand}`
                  : submission.brand}
              </p>
            </div>

            <button
              type="button"
              aria-label="Tutup panel diskusi"
              title="Tutup panel diskusi"
              onClick={onClose}
              className="cs-pressable flex size-8 shrink-0 items-center justify-center rounded-full bg-zinc-900/[0.05] text-zinc-500 hover:bg-zinc-900/[0.09] hover:text-zinc-950"
            >
              <XIcon className="size-4 stroke-[2.2]" />
            </button>
          </header>
        )}

        {/* SCROLLABLE TIMELINE (crisp top boundary, no translucent fade blur) */}
        <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={timelineRef}
          onScroll={() => {
            const el = timelineRef.current
            if (!el) return
            if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) {
              setHasNewMessages(false)
            }
          }}
          style={{
            paddingBottom: `${
              isLatestRevision && canSend ? composerHeightPx + 16 : 28
            }px`,
          }}
          className="cs-scroll-mask flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-3.5"
        >
          {cursor && (
            <div className="mb-3 flex justify-center">
              <button
                type="button"
                onClick={() => void loadMessages(cursor)}
                className="cs-liquid-pill cs-pressable rounded-full px-3.5 py-1 text-xs font-semibold text-zinc-700 hover:text-zinc-950"
              >
                Muat pesan lama
              </button>
            </div>
          )}

          {!revision ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
              <p className="text-[13px] font-medium text-zinc-400">
                Memuat diskusi…
              </p>
            </div>
          ) : timeline.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium text-zinc-400">
                Belum ada diskusi di V{revision.sequence}
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Mulai percakapan atau tandai frame pada preview di samping.
              </p>
            </div>
          ) : (
            timeline.map((item, idx) => {
              const prevItem = idx > 0 ? timeline[idx - 1] : undefined
              const nextItem =
                idx < timeline.length - 1 ? timeline[idx + 1] : undefined
              const isStatus = item.statusEvent !== null
              const prevIsStatus = prevItem ? prevItem.statusEvent !== null : false
              const nextIsStatus = nextItem ? nextItem.statusEvent !== null : false

              const showBreakBefore = hasTimelineTimeBreak(
                prevItem?.at,
                item.at,
              )
              const showBreakAfter = nextItem
                ? hasTimelineTimeBreak(item.at, nextItem.at)
                : true

              const isFirstInGroup =
                isStatus ||
                showBreakBefore ||
                !prevItem ||
                prevIsStatus ||
                prevItem.authorKind !== item.authorKind ||
                prevItem.authorName !== item.authorName

              const isLastInGroup =
                isStatus ||
                showBreakAfter ||
                !nextItem ||
                nextIsStatus ||
                nextItem.authorKind !== item.authorKind ||
                nextItem.authorName !== item.authorName

              const rowSpacingClass = showBreakBefore
                ? isStatus
                  ? 'mt-3'
                  : 'mt-1'
                : isStatus || prevIsStatus
                  ? 'mt-6'
                  : isFirstInGroup
                    ? 'mt-2.5'
                    : 'mt-1'

              const clockLabel = discussionClock(item.at)
              const timeBreakNode = showBreakBefore ? (
                <div
                  className={cn(
                    'flex items-center justify-center select-none',
                    prevIsStatus ? 'mt-5 mb-2.5' : 'my-2.5',
                  )}
                >
                  <span className="rounded-full border border-black/[0.05] bg-zinc-900/[0.045] px-3 py-1 text-[11px] leading-none font-medium text-zinc-500">
                    {shortDateFromIso(item.at)} · {clockLabel}
                  </span>
                </div>
              ) : null

              const statusTone = item.statusEvent
                ? item.statusEvent.status === 'approved'
                  ? {
                      bubble:
                        'border-emerald-600/35 bg-linear-to-br from-emerald-600 to-emerald-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_20px_-6px_rgba(5,150,105,0.38)]',
                      headerBorder: 'border-white/22',
                      headerText: 'text-white',
                      clockText: 'text-emerald-100/85',
                      label: 'approve',
                      Icon: CheckCircle2Icon,
                    }
                  : item.statusEvent.status === 'rejected'
                    ? {
                        bubble:
                          'border-rose-600/35 bg-linear-to-br from-rose-600 to-rose-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_20px_-6px_rgba(225,29,72,0.38)]',
                        headerBorder: 'border-white/22',
                        headerText: 'text-white',
                        clockText: 'text-rose-100/85',
                        label: 'revise',
                        Icon: RotateCcwIcon,
                      }
                    : {
                        bubble:
                          'border-blue-600/35 bg-linear-to-br from-blue-600 to-blue-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_20px_-6px_rgba(37,99,235,0.38)]',
                        headerBorder: 'border-white/22',
                        headerText: 'text-white',
                        clockText: 'text-blue-100/85',
                        label: 'review',
                        Icon: ClockIcon,
                      }
                : null

              const displayBody = stripStatusPrefix(
                item.body,
                item.statusEvent,
              )
              const StatusIcon = statusTone?.Icon
              const canReplyToItem =
                canSend &&
                isLatestRevision &&
                !isStatus &&
                item.messageId !== null &&
                !sending

              const triggerReply = () => {
                if (!item.messageId) return
                setReplyTarget({
                  id: item.messageId,
                  authorName: item.authorName,
                  body:
                    displayBody ||
                    discussionAttachmentShortLabel(item.attachment) ||
                    'Lampiran frame',
                })
                setComposerFocused(true)
                requestAnimationFrame(() =>
                  textareaRef.current?.focus({ preventScroll: true }),
                )
              }

              const statusHeaderNode =
                statusTone && StatusIcon ? (
                  <div
                    className={cn(
                      'mb-1.5 flex items-center gap-1.5 border-b pb-1.5 text-[12px] leading-none font-bold',
                      statusTone.headerBorder,
                      statusTone.headerText,
                    )}
                  >
                    <StatusIcon className="size-3.5 shrink-0 stroke-[2.3]" />
                    <span>{statusTone.label}</span>
                    <span className="font-medium opacity-80">
                      · V{item.sequence}
                    </span>
                  </div>
                ) : null

              if (item.isOwn) {
                return (
                  <div key={item.id} className="flex flex-col">
                    {timeBreakNode}
                    <CreatorSpaceSwipeReply
                      disabled={!mobile || !canReplyToItem}
                      onReply={triggerReply}
                    >
                      <div
                        data-message-id={item.messageId ?? undefined}
                        tabIndex={0}
                        className={cn(
                          'cs-msg-row flex items-center justify-end gap-2 outline-none',
                          rowSpacingClass,
                        )}
                      >
                        {canReplyToItem && (
                          <button
                            type="button"
                            aria-label="Balas pesan ini"
                            onClick={triggerReply}
                            className="cs-hover-reveal cs-pressable flex size-7.5 shrink-0 items-center justify-center rounded-full border border-black/[0.07] bg-white text-zinc-500 shadow-2xs hover:bg-zinc-50 hover:text-zinc-950"
                          >
                            <CornerUpLeftIcon className="size-3.5" />
                          </button>
                        )}

                        <div
                          className={cn(
                            'relative max-w-[80%] rounded-[20px] border px-3.5 py-2 text-[13.5px] leading-[1.42]',
                            statusTone
                              ? cn('w-full', statusTone.bubble)
                              : 'cs-chat-bubble-own',
                            !isFirstInGroup && 'rounded-tr-[7px]',
                            !isLastInGroup && 'rounded-br-[7px]',
                            item.messageId &&
                              highlightedId === item.messageId &&
                              'cs-quote-highlight',
                          )}
                        >
                          {statusHeaderNode}

                          {item.replyTo && (
                            <button
                              type="button"
                              disabled={jumping}
                              aria-label={`Lihat pesan asal dari ${item.replyTo.authorName}`}
                              onClick={(e) =>
                                void jumpToMessage(
                                  item.replyTo!.id,
                                  reduceMotion || e.detail === 0
                                    ? 'instant'
                                    : 'smooth',
                                )
                              }
                              className="mb-1.5 flex w-full flex-col rounded-xl bg-white/85 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-white"
                            >
                              <span className="font-semibold text-zinc-800">
                                {item.replyTo.authorName}
                              </span>
                              <span className="line-clamp-1 text-zinc-500">
                                {item.replyTo.body}
                              </span>
                            </button>
                          )}

                          {item.attachment && (
                            <div className={cn(displayBody && 'mb-2')}>
                              <DiscussionFrameAttachmentCard
                                attachment={item.attachment}
                                size="bubble"
                                onOpen={() =>
                                  setLightboxAttachment(item.attachment!)
                                }
                              />
                            </div>
                          )}

                          {displayBody ? (
                            <p className="break-words whitespace-pre-wrap">
                              {displayBody}
                              <span
                                aria-hidden="true"
                                className="inline-block w-10 select-none"
                              />
                            </p>
                          ) : (
                            <div className="mt-1 flex justify-end">
                              <span
                                className={cn(
                                  'text-[10.5px] leading-none font-medium',
                                  statusTone
                                    ? statusTone.clockText
                                    : 'text-zinc-400',
                                )}
                              >
                                {clockLabel}
                              </span>
                            </div>
                          )}

                          {displayBody && (
                            <span
                              className={cn(
                                'pointer-events-none absolute right-3 bottom-1.5 text-[10.5px] leading-none font-medium select-none',
                                statusTone
                                  ? statusTone.clockText
                                  : 'text-zinc-400',
                              )}
                            >
                              {clockLabel}
                            </span>
                          )}
                        </div>
                      </div>
                    </CreatorSpaceSwipeReply>
                  </div>
                )
              }

              return (
                <div key={item.id} className="flex flex-col">
                  {timeBreakNode}
                  <CreatorSpaceSwipeReply
                    disabled={!mobile || !canReplyToItem}
                    onReply={triggerReply}
                  >
                    <div
                      data-message-id={item.messageId ?? undefined}
                      tabIndex={0}
                      className={cn(
                        'cs-msg-row flex items-start justify-start gap-2 outline-none',
                        rowSpacingClass,
                      )}
                    >
                      <div className="-mt-0.5 flex w-7.5 shrink-0 justify-center">
                        {isFirstInGroup ? (
                          <LiquidBubbleAvatar name={item.authorName} size="md" />
                        ) : null}
                      </div>

                      <div
                        className={cn(
                          'flex max-w-[78%] min-w-0 flex-col items-start',
                          statusTone && 'w-full flex-1',
                        )}
                      >
                        {isFirstInGroup && (
                          <span className="mb-1 pl-1 text-[11.5px] leading-none font-semibold text-zinc-500">
                            {item.authorName}
                          </span>
                        )}

                        <div
                          className={cn(
                            'relative max-w-full rounded-[20px] border px-3.5 py-2 text-[13.5px] leading-[1.42]',
                            statusTone
                              ? cn('w-full', statusTone.bubble)
                              : 'cs-chat-bubble-peer',
                            !isFirstInGroup && 'rounded-tl-[7px]',
                            !isLastInGroup && 'rounded-bl-[7px]',
                            item.messageId &&
                              highlightedId === item.messageId &&
                              'cs-quote-highlight',
                          )}
                        >
                          {statusHeaderNode}

                          {item.replyTo && (
                            <button
                              type="button"
                              disabled={jumping}
                              aria-label={`Lihat pesan asal dari ${item.replyTo.authorName}`}
                              onClick={(e) =>
                                void jumpToMessage(
                                  item.replyTo!.id,
                                  reduceMotion || e.detail === 0
                                    ? 'instant'
                                    : 'smooth',
                                )
                              }
                              className="mb-1.5 flex w-full flex-col rounded-xl border border-black/[0.05] bg-zinc-50 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-zinc-100"
                            >
                              <span className="font-semibold text-zinc-800">
                                {item.replyTo.authorName}
                              </span>
                              <span className="line-clamp-1 text-zinc-500">
                                {item.replyTo.body}
                              </span>
                            </button>
                          )}

                          {item.attachment && (
                            <div className={cn(displayBody && 'mb-2')}>
                              <DiscussionFrameAttachmentCard
                                attachment={item.attachment}
                                size="bubble"
                                onOpen={() =>
                                  setLightboxAttachment(item.attachment!)
                                }
                              />
                            </div>
                          )}

                          {displayBody ? (
                            <p className="break-words whitespace-pre-wrap">
                              {displayBody}
                              <span
                                aria-hidden="true"
                                className="inline-block w-10 select-none"
                              />
                            </p>
                          ) : (
                            <div className="mt-1 flex justify-end">
                              <span
                                className={cn(
                                  'text-[10.5px] leading-none font-medium',
                                  statusTone
                                    ? statusTone.clockText
                                    : 'text-zinc-400',
                                )}
                              >
                                {clockLabel}
                              </span>
                            </div>
                          )}

                          {displayBody && (
                            <span
                              className={cn(
                                'pointer-events-none absolute right-3 bottom-1.5 text-[10.5px] leading-none font-medium select-none',
                                statusTone
                                  ? statusTone.clockText
                                  : 'text-zinc-400',
                              )}
                            >
                              {clockLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      {canReplyToItem && (
                        <button
                          type="button"
                          aria-label="Balas pesan ini"
                          onClick={triggerReply}
                          className={cn(
                            'cs-hover-reveal cs-pressable flex size-7.5 shrink-0 items-center justify-center rounded-full border border-black/[0.07] bg-white text-zinc-500 shadow-2xs hover:bg-zinc-50 hover:text-zinc-950',
                            isFirstInGroup ? 'mt-6' : 'mt-1.5',
                          )}
                        >
                          <CornerUpLeftIcon className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </CreatorSpaceSwipeReply>
                </div>
              )
            })
          )}

          {!isLatestRevision && revision && (
            <div className="my-5 flex items-center justify-center">
              <span className="rounded-full border border-black/[0.05] bg-zinc-900/[0.04] px-3.5 py-1 text-[11px] font-medium text-zinc-400">
                Diskusi V{revision.sequence} sudah ditutup · Pilih V
                {submission.latestSequence} untuk membalas
              </span>
            </div>
          )}
        </div>
        </div>

        {/* FLOATING `Pesan baru ↓` PILL */}
        {hasNewMessages && (
          <div className="pointer-events-none absolute inset-x-0 bottom-22 z-30 flex justify-center">
            <button
              type="button"
              onClick={(e) => {
                timelineRef.current?.scrollTo({
                  top: timelineRef.current.scrollHeight,
                  behavior:
                    reduceMotion || e.detail === 0 ? 'instant' : 'smooth',
                })
                setHasNewMessages(false)
              }}
              className="cs-pressable pointer-events-auto rounded-full bg-[#141416] px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg"
            >
              Pesan baru ↓
            </button>
          </div>
        )}

        {/* MORPHING COMPOSER (Only on Latest Revision when `canSend`) */}
        {isLatestRevision && canSend && (
          <div
            ref={composerRootRef}
            data-prevent-auto-reload={
              draft.trim().length > 0 ||
              replyTarget !== null ||
              pendingAttachment !== null ||
              uploadingMedia !== null ||
              actionMode !== null ||
              sending
                ? 'true'
                : undefined
            }
            className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col bg-linear-to-t from-white via-white/85 to-transparent px-3.5 pt-4 pb-[max(0.85rem,env(safe-area-inset-bottom))]"
          >
            <input
              ref={mediaInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.mov"
              onChange={(e) => void handleGalleryFileSelected(e)}
              className="hidden"
              aria-label="Pilih foto atau video dari galeri"
            />
            {quickOpen && (
              <div
                role="menu"
                aria-label="Menu lampiran dan balasan cepat"
                style={{ transformOrigin: 'bottom left' }}
                className="cs-liquid-popover cs-msg-live pointer-events-auto mb-2 flex w-full max-w-[330px] flex-col gap-0.5 rounded-2xl border border-black/[0.08] bg-white/96 p-1.5 shadow-[0_18px_40px_rgba(0,0,0,0.10)] backdrop-blur-xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={uploadingMedia !== null || sending}
                  onClick={() => {
                    setQuickOpen(false)
                    mediaInputRef.current?.click()
                  }}
                  className="cs-pressable flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-zinc-100 disabled:pointer-events-none disabled:opacity-50"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                    <ImagePlusIcon className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-xs font-semibold text-zinc-900">
                      Foto / Video dari Galeri
                    </span>
                    <span className="truncate text-[10.5px] text-zinc-500">
                      Maks 10 MB foto · 100 MB video
                    </span>
                  </span>
                </button>
                <div
                  aria-hidden="true"
                  className="mx-2 my-1 h-px bg-black/[0.06]"
                />
                <span className="px-2.5 pt-0.5 pb-0.5 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                  Template Cepat
                </span>
                {quickReplies.map((tpl) => (
                  <button
                    key={tpl}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setDraft((curr) => (curr ? `${curr} ${tpl}` : tpl))
                      setQuickOpen(false)
                      setComposerFocused(true)
                      textareaRef.current?.focus({ preventScroll: true })
                    }}
                    className="cs-pressable rounded-xl px-2.5 py-2 text-left text-xs leading-snug text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
                  >
                    {tpl}
                  </button>
                ))}
              </div>
            )}

            <div
              onClick={() => {
                if (!composerExpanded) {
                  setComposerFocused(true)
                  if (actionMode === 'review') {
                    firstLinkInputRef.current?.focus({ preventScroll: true })
                  } else {
                    textareaRef.current?.focus({ preventScroll: true })
                  }
                }
              }}
              style={{
                borderRadius: composerExpanded ? '24px' : '999px',
                transition:
                  'border-radius 280ms cubic-bezier(0.32, 0.72, 0, 1), box-shadow 220ms ease, background-color 220ms ease',
              }}
              className={cn(
                'cs-liquid-composer pointer-events-auto relative flex w-full flex-col overflow-hidden px-3.5',
                composerExpanded ? 'py-2.5' : 'py-2',
              )}
            >
              {/* Top Tray (Pending Frame Attachment or Quoted Reply) */}
              <div
                aria-hidden={!hasTopTray}
                style={{
                  gridTemplateRows: hasTopTray ? '1fr' : '0fr',
                  opacity: hasTopTray ? 1 : 0,
                  transition:
                    'grid-template-rows 260ms cubic-bezier(0.32, 0.72, 0, 1), opacity 180ms ease',
                }}
                className="grid"
              >
                <div className="min-h-0 overflow-hidden">
                  <div className="mb-2 flex flex-col gap-1.5">
                    {uploadingMedia && (
                      <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-black/[0.06] bg-zinc-50 px-2.5 py-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <div className="cs-media-stage relative h-11 w-9 shrink-0 overflow-hidden rounded-lg border border-black/10 bg-slate-900">
                            {uploadingMedia.kind === 'photo' ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={uploadingMedia.previewUrl}
                                alt=""
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <video
                                src={uploadingMedia.previewUrl}
                                muted
                                playsInline
                                preload="metadata"
                                className="h-full w-full object-cover"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-xs font-semibold text-zinc-900">
                                Mengunggah{' '}
                                {uploadingMedia.kind === 'video'
                                  ? 'video'
                                  : 'foto'}
                                …
                              </p>
                              <span className="shrink-0 text-[11px] font-semibold text-indigo-600 tabular-nums">
                                {uploadingMedia.progress}%
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80">
                              <div
                                style={{
                                  width: `${Math.max(5, uploadingMedia.progress)}%`,
                                }}
                                className="h-full rounded-full bg-indigo-600 transition-[width] duration-150"
                              />
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label="Batalkan upload media"
                          onClick={(e) => {
                            e.stopPropagation()
                            cancelInFlightUpload()
                          }}
                          className="cs-pressable flex size-6 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-900"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </div>
                    )}

                    {pendingAttachment && (
                      <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-black/[0.06] bg-zinc-50 px-2.5 py-1.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <DiscussionFrameAttachmentCard
                            attachment={pendingAttachment}
                            previewOverrideUrl={
                              pendingAttachment.uploadedMediaKey &&
                              pendingMediaPreview?.key ===
                                pendingAttachment.uploadedMediaKey
                                ? pendingMediaPreview.url
                                : null
                            }
                            size="tray"
                          />
                          <div className="min-w-0">
                            {isGalleryDiscussionAttachment(pendingAttachment) ? (
                              <>
                                <p className="truncate text-xs font-semibold text-zinc-900">
                                  {pendingAttachment.mediaKind === 'video'
                                    ? 'Video siap dikirim'
                                    : 'Foto siap dikirim'}
                                </p>
                                <p className="truncate text-[11px] text-zinc-500">
                                  {pendingMediaPreview?.fileName ||
                                    (pendingAttachment.mediaKind === 'video'
                                      ? 'Lampiran video galeri'
                                      : 'Lampiran foto galeri')}
                                </p>
                              </>
                            ) : (
                              <>
                                <p className="truncate text-xs font-semibold text-zinc-900">
                                  Frame V{pendingAttachment.revisionSequence}
                                  {pendingAttachment.timestampLabel
                                    ? ` · ${pendingAttachment.timestampLabel}`
                                    : ''}
                                </p>
                                <p className="truncate text-[11px] text-zinc-500">
                                  {pendingAnnotationsCount > 0
                                    ? `${pendingAnnotationsCount} tanda pada frame`
                                    : 'Tangkapan frame siap dikirim'}
                                  {pendingAttachment.mediaKind === 'drive'
                                    ? ' · dasar: cover Google Drive'
                                    : ''}
                                </p>
                              </>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={
                            isGalleryDiscussionAttachment(pendingAttachment)
                              ? 'Hapus lampiran media'
                              : 'Hapus lampiran frame'
                          }
                          onClick={(e) => {
                            e.stopPropagation()
                            if (pendingAttachment.uploadedMediaKey) {
                              clearPendingUploadedMedia(true)
                            }
                            setPendingAttachment(null)
                          }}
                          className="cs-pressable flex size-6 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-900"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </div>
                    )}

                    {replyTarget && (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-black/[0.05] bg-zinc-50 px-3 py-1.5 text-xs">
                        <div className="min-w-0 border-l-2 border-zinc-900 pl-2">
                          <p className="truncate font-semibold text-zinc-900">
                            Membalas {replyTarget.authorName}
                          </p>
                          <p className="line-clamp-1 text-zinc-500">
                            {replyTarget.body}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label="Batalkan balasan"
                          onClick={(e) => {
                            e.stopPropagation()
                            setReplyTarget(null)
                          }}
                          className="cs-pressable flex size-6 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-900"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 1: Textarea OR Creator Inline Revision Link Fields */}
              {actionMode === 'review' ? (
                <div className="flex flex-col gap-2 pt-0.5 pb-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-blue-600">
                      Submit Link Baru · V{nextRevisionSeq}
                    </span>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={(e) => {
                        e.stopPropagation()
                        setActionMode(null)
                        setLinkAttempted(false)
                      }}
                      className="cs-pressable text-[11.5px] font-medium text-zinc-400 hover:text-zinc-800"
                    >
                      Batal
                    </button>
                  </div>

                  <div className="flex max-h-[144px] flex-col gap-1.5 overflow-y-auto pr-0.5">
                    {revisionLinks.map((link, idx) => {
                      const checkState = linkValidation.states[idx]
                      return (
                        <div key={idx} className="flex items-center gap-1.5">
                          <div
                            className={cn(
                              'flex min-w-0 flex-1 items-center gap-2 rounded-xl border bg-zinc-50/90 px-2.5 py-1.5 transition-colors focus-within:bg-white',
                              checkState?.status === 'error' ||
                                (linkAttempted && !link.trim())
                                ? 'border-rose-400'
                                : checkState?.status === 'valid'
                                  ? 'border-emerald-500/40'
                                  : 'border-black/[0.08] focus-within:border-blue-500/50',
                            )}
                          >
                            <Link2Icon className="size-3.5 shrink-0 text-zinc-400" />
                            <input
                              ref={idx === 0 ? firstLinkInputRef : undefined}
                              type="url"
                              disabled={sending}
                              value={link}
                              aria-label={
                                revisionLinks.length > 1
                                  ? `Link revisi slide ${idx + 1}`
                                  : 'Link video revisi'
                              }
                              placeholder={
                                revisionLinks.length > 1
                                  ? `Slide ${idx + 1} · https://drive.google.com/file/d/...`
                                  : 'https://drive.google.com/file/d/...'
                              }
                              onChange={(e) => {
                                const val = e.target.value
                                setRevisionLinks((prev) =>
                                  prev.map((item, i) => (i === idx ? val : item)),
                                )
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  void handleSubmit()
                                }
                              }}
                              className="cs-composer-input min-w-0 flex-1 bg-transparent text-[13px] text-zinc-950 outline-none placeholder:text-zinc-400"
                            />
                            {checkState?.status === 'checking' && (
                              <LoaderCircleIcon className="size-3.5 shrink-0 animate-spin text-zinc-400" />
                            )}
                            {checkState?.status === 'valid' && (
                              <CheckCircle2Icon className="size-3.5 shrink-0 text-emerald-600" />
                            )}
                            {checkState?.status === 'error' && (
                              <AlertCircleIcon className="size-3.5 shrink-0 text-rose-500" />
                            )}
                          </div>

                          {revisionLinks.length > 1 && (
                            <button
                              type="button"
                              disabled={sending}
                              aria-label={`Hapus link slide ${idx + 1}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                setRevisionLinks((prev) =>
                                  prev.filter((_, i) => i !== idx),
                                )
                              }}
                              className="cs-pressable flex size-7 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-rose-600"
                            >
                              <Trash2Icon className="size-3.5" />
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {revisionUnchanged && (
                    <p className="text-[11px] font-medium text-amber-600">
                      Ganti minimal satu link dengan file Google Drive revisi yang baru.
                    </p>
                  )}
                  {(linkAttempted || revisionDriveParseError) &&
                    revisionDriveParseError && (
                      <p className="text-[11px] font-medium text-rose-500">
                        {revisionDriveParseError}
                      </p>
                    )}

                  <button
                    type="button"
                    disabled={sending}
                    onClick={(e) => {
                      e.stopPropagation()
                      setRevisionLinks((prev) => [...prev, ''])
                    }}
                    className="cs-pressable inline-flex w-fit items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11.5px] font-semibold text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <PlusIcon className="size-3.5" />
                    <span>Tambah slide link</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <div
                    style={{
                      width: composerExpanded ? '0px' : '24px',
                      opacity: composerExpanded ? 0 : 1,
                      marginRight: composerExpanded ? '-8px' : '0px',
                      transition:
                        'width 220ms cubic-bezier(0.32, 0.72, 0, 1), opacity 150ms ease, margin-right 220ms cubic-bezier(0.32, 0.72, 0, 1)',
                    }}
                    className="flex shrink-0 items-center overflow-hidden"
                  >
                    <button
                      type="button"
                      tabIndex={composerExpanded ? -1 : 0}
                      aria-label="Lampiran dan template balasan cepat"
                      onClick={(e) => {
                        e.stopPropagation()
                        setComposerFocused(true)
                        setQuickOpen(true)
                      }}
                      className="cs-pressable flex size-6 items-center justify-center text-zinc-500 hover:text-zinc-950"
                    >
                      <PlusIcon className="size-5 stroke-[1.8]" />
                    </button>
                  </div>

                  <textarea
                    ref={textareaRef}
                    rows={1}
                    disabled={sending}
                    value={draft}
                    aria-label={`Pesan diskusi · v${revision?.sequence ?? submission.latestSequence}`}
                    onFocus={() => setComposerFocused(true)}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault()
                        void handleSubmit()
                      }
                    }}
                    placeholder={
                      actionMode === 'approve'
                        ? 'Catatan approve (opsional)...'
                        : actionMode === 'revisi'
                          ? 'Jelaskan bagian yang perlu direvisi...'
                          : canReviewerDecide
                            ? 'Tulis pesan atau catatan review...'
                            : 'Tulis pesan...'
                    }
                    className="cs-composer-input max-h-[104px] min-h-[24px] flex-1 resize-none bg-transparent py-0.5 text-[14px] leading-[22px] text-zinc-950 outline-none placeholder:text-zinc-400"
                  />

                  <div
                    style={{
                      width: composerExpanded ? '0px' : '24px',
                      opacity: composerExpanded ? 0 : 1,
                      marginLeft: composerExpanded ? '-8px' : '0px',
                      transition:
                        'width 220ms cubic-bezier(0.32, 0.72, 0, 1), opacity 150ms ease, margin-left 220ms cubic-bezier(0.32, 0.72, 0, 1)',
                    }}
                    className="flex shrink-0 items-center justify-end overflow-hidden"
                  >
                    <button
                      type="button"
                      tabIndex={composerExpanded ? -1 : 0}
                      aria-label="Kirim pesan"
                      onClick={(e) => {
                        e.stopPropagation()
                        if (canSubmit) void handleSubmit()
                        else {
                          setComposerFocused(true)
                          textareaRef.current?.focus({ preventScroll: true })
                        }
                      }}
                      className={cn(
                        'cs-pressable flex size-6 items-center justify-center transition-colors',
                        canSubmit ? 'text-zinc-950' : 'text-zinc-400',
                      )}
                    >
                      <ArrowUpIcon className="size-5 stroke-[2]" />
                    </button>
                  </div>
                </div>
              )}

              {/* Row 2: Morphing Action Toolbar (`+`, `Approve`/`Revisi`/`Review` or turn hint, and `↑`) */}
              <div
                aria-hidden={!composerExpanded}
                style={{
                  gridTemplateRows: composerExpanded ? '1fr' : '0fr',
                  opacity: composerExpanded ? 1 : 0,
                  transition:
                    'grid-template-rows 260ms cubic-bezier(0.32, 0.72, 0, 1), opacity 190ms ease',
                }}
                className="grid"
              >
                <div className="min-h-0 overflow-hidden">
                  <div className="mt-2 flex items-center justify-between gap-2 pt-1">
                    <div className="flex min-w-0 items-center gap-1">
                      {actionMode !== 'review' && (
                        <button
                          type="button"
                          tabIndex={composerExpanded ? 0 : -1}
                          aria-label="Lampiran dan template balasan cepat"
                          aria-expanded={quickOpen}
                          onClick={(e) => {
                            e.stopPropagation()
                            setQuickOpen((prev) => !prev)
                          }}
                          className={cn(
                            'cs-pressable flex size-7 shrink-0 items-center justify-center rounded-full transition-colors',
                            quickOpen
                              ? 'bg-zinc-900/10 text-zinc-950'
                              : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950',
                          )}
                        >
                          <PlusIcon
                            className={cn(
                              'size-5 stroke-[1.9] transition-transform duration-200',
                              quickOpen && 'rotate-45',
                            )}
                          />
                        </button>
                      )}

                      {actionMode !== 'review' && (
                        <span
                          aria-hidden="true"
                          className="mx-0.5 h-3.5 w-px shrink-0 bg-black/10"
                        />
                      )}

                      {canReviewerDecide ? (
                        <div
                          data-slot="discussion-actions"
                          className="flex items-center gap-1 overflow-x-auto"
                        >
                          <button
                            type="button"
                            disabled={sending}
                            tabIndex={composerExpanded ? 0 : -1}
                            aria-pressed={actionMode === 'approve'}
                            onClick={(e) => {
                              e.stopPropagation()
                              setActionMode((curr) =>
                                curr === 'approve' ? null : 'approve',
                              )
                              textareaRef.current?.focus({ preventScroll: true })
                            }}
                            className={cn(
                              'cs-pressable inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap',
                              actionMode === 'approve'
                                ? 'bg-emerald-600 text-white shadow-2xs'
                                : 'bg-transparent text-emerald-600 hover:bg-emerald-50',
                            )}
                          >
                            <CheckCircle2Icon className="size-3.5" />
                            Approve
                          </button>

                          <button
                            type="button"
                            disabled={sending}
                            tabIndex={composerExpanded ? 0 : -1}
                            aria-pressed={actionMode === 'revisi'}
                            onClick={(e) => {
                              e.stopPropagation()
                              setActionMode((curr) =>
                                curr === 'revisi' ? null : 'revisi',
                              )
                              textareaRef.current?.focus({ preventScroll: true })
                            }}
                            className={cn(
                              'cs-pressable inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap',
                              actionMode === 'revisi'
                                ? 'bg-rose-500 text-white shadow-2xs'
                                : 'bg-transparent text-rose-500 hover:bg-rose-50',
                            )}
                          >
                            <RotateCcwIcon className="size-3.5" />
                            Revisi
                          </button>
                        </div>
                      ) : canCreatorSubmitReviewLink ? (
                        <div
                          data-slot="discussion-actions"
                          className="flex items-center gap-1 overflow-x-auto"
                        >
                          <button
                            type="button"
                            disabled={sending}
                            tabIndex={composerExpanded ? 0 : -1}
                            aria-pressed={actionMode === 'review'}
                            onClick={(e) => {
                              e.stopPropagation()
                              setQuickOpen(false)
                              setLinkAttempted(false)
                              setRevisionLinks(
                                submission.mediaLinks ?? [submission.driveUrl],
                              )
                              setActionMode((curr) => {
                                const next = curr === 'review' ? null : 'review'
                                requestAnimationFrame(() => {
                                  if (next === 'review') {
                                    firstLinkInputRef.current?.focus({
                                      preventScroll: true,
                                    })
                                  } else {
                                    textareaRef.current?.focus({
                                      preventScroll: true,
                                    })
                                  }
                                })
                                return next
                              })
                            }}
                            className={cn(
                              'cs-pressable inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap',
                              actionMode === 'review'
                                ? 'bg-blue-600 text-white shadow-2xs'
                                : 'bg-transparent text-blue-600 hover:bg-blue-50',
                            )}
                          >
                            <ClockIcon className="size-3.5" />
                            Review
                          </button>
                        </div>
                      ) : submission.status === 'rejected' ? (
                        <span className="inline-flex min-w-0 items-center gap-1.5 truncate pl-1.5 text-[11.5px] font-medium text-zinc-400">
                          <RotateCcwIcon className="size-3 shrink-0 text-rose-400" />
                          <span className="truncate">
                            Menunggu link revisi creator…
                          </span>
                        </span>
                      ) : submission.status === 'need_review' ? (
                        <span className="inline-flex min-w-0 items-center gap-1.5 truncate pl-1.5 text-[11.5px] font-medium text-zinc-400">
                          <ClockIcon className="size-3 shrink-0 text-blue-500/80" />
                          <span className="truncate">
                            Menunggu review tim brand…
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex min-w-0 items-center gap-1.5 truncate pl-1.5 text-[11.5px] font-medium text-zinc-400">
                          <CheckCircle2Icon className="size-3 shrink-0 text-emerald-500/85" />
                          <span className="truncate">Konten sudah disetujui</span>
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={sending}
                      tabIndex={composerExpanded ? 0 : -1}
                      aria-label={
                        sending
                          ? 'Mengirim pesan'
                          : actionMode === 'review'
                            ? 'Submit link revisi'
                            : 'Kirim pesan'
                      }
                      onClick={(e) => {
                        if (!composerExpanded) return
                        e.stopPropagation()
                        void handleSubmit()
                      }}
                      className={cn(
                        'cs-pressable flex size-7 shrink-0 items-center justify-center rounded-full transition-colors duration-200',
                        composerExpanded
                          ? 'pointer-events-auto'
                          : 'pointer-events-none',
                        canSubmit
                          ? actionMode === 'approve'
                            ? 'bg-emerald-600 text-white'
                            : actionMode === 'revisi'
                              ? 'bg-rose-500 text-white'
                              : actionMode === 'review'
                                ? 'bg-blue-600 text-white'
                                : 'bg-[#141416] text-white'
                          : composerExpanded
                            ? 'text-zinc-300'
                            : 'text-zinc-400',
                      )}
                    >
                      {sending ? (
                        <LoaderCircleIcon className="size-4 animate-spin" />
                      ) : (
                        <ArrowUpIcon
                          className={cn(
                            'size-4.5 transition-all duration-200',
                            composerExpanded ? 'stroke-[2.3]' : 'stroke-[2]',
                          )}
                        />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <DiscussionAttachmentLightbox
        attachment={lightboxAttachment}
        onClose={() => setLightboxAttachment(null)}
      />
    </>
  )
}
