'use client'

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import Image from 'next/image'
import { createPortal } from 'react-dom'
import {
  ArrowUpIcon,
  BoldIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClapperboardIcon,
  ExternalLinkIcon,
  MessageCircleIcon,
  Minimize2Icon,
  PencilIcon,
  PlayIcon,
  SquareDashedIcon,
  Trash2Icon,
  TypeIcon,
  Undo2Icon,
  XIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { DrivePreview } from './drive-preview'
import type { CreatorSpacePreviewMedia } from './creator-space-media-preview'
import {
  drivePreviewUrl,
  isGalleryDiscussionAttachment,
  type CreatorSpaceSubmissionView,
  type DiscussionFrameAttachment,
  type DiscussionStroke,
  type DiscussionStrokePoint,
  type DiscussionTextAnnotation,
} from '@/lib/creator-space-types'

export interface CreatorSpaceRevisionDetail {
  id: string
  sequence: number
  driveUrl: string
  submittedAt: string
  media?: CreatorSpacePreviewMedia[]
}

export const DRAW_COLORS = [
  { id: 'red', label: 'Merah', value: '#ef4444' },
  { id: 'yellow', label: 'Kuning', value: '#facc15' },
  { id: 'green', label: 'Hijau', value: '#22c55e' },
  { id: 'blue', label: 'Biru', value: '#3b82f6' },
  { id: 'white', label: 'Putih', value: '#ffffff' },
] as const

export const BRUSH_SIZES = [
  { id: 'thin', label: 'Tipis', strokeWidth: 1.1, dotPx: 5 },
  { id: 'medium', label: 'Sedang', strokeWidth: 2.0, dotPx: 8 },
  { id: 'thick', label: 'Tebal', strokeWidth: 3.4, dotPx: 12 },
] as const

export function buildSmoothSvgPath(points: readonly DiscussionStrokePoint[]): string {
  if (points.length === 0) return ''
  if (points.length === 1) {
    const p = points[0]
    return `M ${p.x.toFixed(2)} ${p.y.toFixed(2)} L ${(p.x + 0.1).toFixed(2)} ${(p.y + 0.1).toFixed(2)}`
  }
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`
  for (let i = 1; i < points.length - 1; i++) {
    const curr = points[i]
    const next = points[i + 1]
    const midX = (curr.x + next.x) / 2
    const midY = (curr.y + next.y) / 2
    d += ` Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)}, ${midX.toFixed(2)} ${midY.toFixed(2)}`
  }
  const last = points[points.length - 1]
  d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`
  return d
}

export function getStrokeBoundsPercent(stroke: DiscussionStroke) {
  let minX = 100
  let maxX = 0
  let minY = 177.78
  let maxY = 0
  for (const p of stroke.points) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }
  const padX = 3.2
  const padY = 4.2
  const left = Math.max(1, minX - padX)
  const right = Math.min(99, maxX + padX)
  const top = Math.max(1, ((minY - padY) / 177.78) * 100)
  const bottom = Math.min(99, ((maxY + padY) / 177.78) * 100)
  return {
    left,
    top,
    width: Math.max(8, right - left),
    height: Math.max(6, bottom - top),
  }
}

export function findNearestStrokeId(
  strokes: readonly DiscussionStroke[],
  ptX: number,
  ptY: number,
  threshold = 7.5,
): string | null {
  let bestId: string | null = null
  let bestDist = threshold
  for (let sIdx = strokes.length - 1; sIdx >= 0; sIdx--) {
    const stroke = strokes[sIdx]
    for (const p of stroke.points) {
      const dist = Math.hypot(p.x - ptX, p.y - ptY)
      if (dist < bestDist) {
        bestDist = dist
        bestId = stroke.id
      }
    }
  }
  return bestId
}

export function textTagColors(color: string, transparentBg: boolean): CSSProperties {
  if (transparentBg) {
    const isLight =
      color.toLowerCase() === '#ffffff' || color.toLowerCase() === '#facc15'
    return {
      backgroundColor: 'rgba(15, 23, 42, 0.56)',
      color,
      borderColor: isLight ? 'rgba(255,255,255,0.45)' : color,
      backdropFilter: 'blur(8px)',
    }
  }
  const darkText =
    color.toLowerCase() === '#ffffff' ||
    color.toLowerCase() === '#facc15' ||
    color.toLowerCase() === '#22c55e'
  return {
    backgroundColor: color,
    color: darkText ? '#09090b' : '#ffffff',
    borderColor: 'rgba(255,255,255,0.5)',
  }
}

/** Extracts a Google Drive file id from `/file/d/<id>/…` or `?id=<id>` URLs. */
export function driveFileIdFromUrl(value: string | undefined | null): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com') return null
    const fromPath = /\/file\/d\/([\w-]{10,})/.exec(url.pathname)?.[1]
    const id = fromPath ?? url.searchParams.get('id')
    return id && /^[\w-]{10,}$/.test(id) ? id : null
  } catch {
    return null
  }
}

/**
 * Public Drive thumbnail for a file shared via link. A cross-origin Drive
 * iframe cannot be read as pixels, so this is the base image for frame
 * attachments of Drive-backed media (video poster frame or the photo itself).
 */
export function driveThumbnailUrl(fileId: string, width = 1000): string {
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w${width}`
}

function attachmentBaseImageUrl(attachment: DiscussionFrameAttachment): string | null {
  // Stored snapshot (object storage via an authorized app route) wins: it
  // survives the creator deleting or unsharing the Drive file.
  if (attachment.snapshotUrl?.startsWith('/api/creator-space/')) return attachment.snapshotUrl
  if (attachment.mediaKind === 'photo' && attachment.mediaUrl) return attachment.mediaUrl
  if (attachment.mediaKind !== 'drive') return null
  if (attachment.mediaUrl?.startsWith('https://drive.google.com/thumbnail')) {
    return attachment.mediaUrl
  }
  // Older attachments stored only the Drive source link; derive the thumbnail.
  const fileId = driveFileIdFromUrl(attachment.sourceUrl)
  return fileId ? driveThumbnailUrl(fileId) : null
}

function formatMediaTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const whole = Math.floor(seconds)
  const mins = Math.floor(whole / 60)
  const secs = whole % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function LiquidVersionPill({
  revisions,
  activeRevisionId,
  onSelect,
  variant = 'preview',
}: {
  revisions: readonly CreatorSpaceRevisionDetail[]
  activeRevisionId: string
  onSelect: (revisionId: string) => void
  variant?: 'drawer' | 'preview'
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false })

  const updateScrollEdges = useCallback(() => {
    const el = trackRef.current
    if (!el) return
    const left = el.scrollLeft > 2
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
    setScrollEdges((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right },
    )
  }, [])

  useEffect(() => {
    const activeBtn = trackRef.current?.querySelector<HTMLElement>(
      '[data-active-ver="true"]',
    )
    activeBtn?.scrollIntoView({
      behavior: 'smooth',
      inline: 'nearest',
      block: 'nearest',
    })
    const id = window.setTimeout(updateScrollEdges, 220)
    updateScrollEdges()
    return () => window.clearTimeout(id)
  }, [activeRevisionId, revisions.length, updateScrollEdges])

  const maskGradient =
    scrollEdges.left && scrollEdges.right
      ? 'linear-gradient(to right, transparent 0px, #000 12px, #000 calc(100% - 12px), transparent 100%)'
      : scrollEdges.left
        ? 'linear-gradient(to right, transparent 0px, #000 12px, #000 100%)'
        : scrollEdges.right
          ? 'linear-gradient(to right, #000 0px, #000 calc(100% - 12px), transparent 100%)'
          : undefined

  if (revisions.length === 0) return null

  return (
    <div
      className={cn(
        'flex min-w-0 items-center rounded-full p-1',
        variant === 'preview'
          ? 'cs-liquid-preview-pill h-8 max-w-full'
          : 'cs-liquid-pill h-8 w-fit max-w-full',
      )}
    >
      <div
        ref={trackRef}
        onScroll={updateScrollEdges}
        style={
          maskGradient
            ? {
                WebkitMaskImage: maskGradient,
                maskImage: maskGradient,
              }
            : undefined
        }
        className="flex min-w-0 flex-nowrap items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {revisions.map((rev) => {
          const active = rev.id === activeRevisionId
          return (
            <button
              key={rev.id}
              type="button"
              data-active-ver={active ? 'true' : undefined}
              onClick={(e) => {
                e.stopPropagation()
                onSelect(rev.id)
              }}
              className={cn(
                'cs-pressable inline-flex h-6 min-w-8 shrink-0 items-center justify-center rounded-full px-2.5 text-[11.5px] font-semibold tracking-tight whitespace-nowrap',
                active
                  ? 'bg-[#141416] text-white shadow-2xs'
                  : variant === 'preview'
                    ? 'bg-transparent text-slate-800 hover:bg-black/[0.06] hover:text-slate-950'
                    : 'bg-transparent text-zinc-500 hover:bg-black/[0.04] hover:text-zinc-950',
              )}
            >
              V{rev.sequence}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function DiscussionFrameAttachmentCard({
  attachment,
  size = 'bubble',
  previewOverrideUrl = null,
  onOpen,
}: {
  attachment: DiscussionFrameAttachment
  size?: 'tray' | 'bubble' | 'lightbox'
  previewOverrideUrl?: string | null
  onOpen?: () => void
}) {
  const isSmall = size === 'tray'
  const isLarge = size === 'lightbox'
  const isGallery = isGalleryDiscussionAttachment(attachment)
  const hasAnnotations = attachment.strokes.length > 0 || attachment.texts.length > 0
  const effectiveVideoUrl =
    attachment.mediaKind === 'video'
      ? (previewOverrideUrl ?? attachment.mediaUrl ?? null)
      : null
  const baseImageUrl =
    attachment.mediaKind === 'photo' && previewOverrideUrl
      ? previewOverrideUrl
      : attachmentBaseImageUrl(attachment)
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null)
  const showBaseImage = baseImageUrl !== null && failedImageUrl !== baseImageUrl

  if (isLarge && isGallery && !hasAnnotations) {
    if (attachment.mediaKind === 'video' && effectiveVideoUrl) {
      return (
        <div className="cs-media-stage relative overflow-hidden rounded-[24px] border border-white/25 bg-slate-950 shadow-2xl">
          <video
            src={effectiveVideoUrl}
            controls
            autoPlay
            playsInline
            preload="metadata"
            className="max-h-[78dvh] max-w-[min(90vw,560px)] object-contain"
          />
        </div>
      )
    }
    if (showBaseImage) {
      return (
        <div className="cs-media-stage relative overflow-hidden rounded-[24px] border border-white/25 bg-slate-950 shadow-2xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={baseImageUrl}
            alt={attachment.brand ?? 'Lampiran foto'}
            referrerPolicy="no-referrer"
            onError={() => setFailedImageUrl(baseImageUrl)}
            className="max-h-[78dvh] max-w-[min(90vw,560px)] object-contain select-none"
          />
        </div>
      )
    }
  }

  const badgeText = isGallery
    ? attachment.mediaKind === 'video'
      ? 'Video'
      : 'Foto'
    : attachment.timestampLabel ||
      (attachment.slideIndex !== undefined
        ? `Slide ${attachment.slideIndex + 1}`
        : 'Frame')

  const content = (
    <div
      className={cn(
        'cs-media-stage relative overflow-hidden select-none',
        isSmall
          ? 'h-12 w-10 shrink-0 rounded-lg border border-black/10 bg-slate-900 shadow-2xs'
          : isLarge
            ? 'aspect-[9/16] max-h-[78dvh] w-[min(86vw,380px)] rounded-[28px] border border-white/30 bg-slate-950 shadow-2xl'
            : isGallery
              ? 'aspect-[3/4] w-[156px] rounded-2xl border border-black/10 bg-slate-900 shadow-xs'
              : 'aspect-[9/16] w-[144px] rounded-2xl border border-black/10 bg-slate-900 shadow-xs',
      )}
    >
      {/* Underlying Media Thumbnail / Frame */}
      {showBaseImage ? (
        <Image
          src={baseImageUrl}
          alt={
            attachment.brand ??
            (isGallery ? 'Lampiran foto' : 'Frame lampiran')
          }
          fill
          unoptimized
          referrerPolicy="no-referrer"
          sizes={isLarge ? '380px' : '160px'}
          className={cn(isGallery && !isLarge ? 'object-cover' : 'object-contain')}
          onError={() => setFailedImageUrl(baseImageUrl)}
        />
      ) : attachment.mediaKind === 'video' && effectiveVideoUrl ? (
        <>
          <video
            src={effectiveVideoUrl}
            controls={isLarge}
            autoPlay={isLarge}
            muted={!isLarge}
            playsInline
            preload="metadata"
            className={cn(
              'h-full w-full',
              isSmall ? 'object-cover' : 'object-contain',
            )}
          />
          {!isLarge && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/15">
              <span
                className={cn(
                  'flex items-center justify-center rounded-full border border-white/30 bg-slate-950/65 text-white shadow-md backdrop-blur-md',
                  isSmall ? 'size-5' : 'size-9',
                )}
              >
                <PlayIcon
                  className={cn(
                    'translate-x-[0.5px] fill-current',
                    isSmall ? 'size-2.5' : 'size-4',
                  )}
                />
              </span>
            </div>
          )}
        </>
      ) : (
        <div
          style={{
            background:
              'linear-gradient(165deg, #dbeafe 0%, #bfdbfe 48%, #1e293b 100%)',
          }}
          className="flex h-full w-full flex-col items-center justify-center px-2 text-center"
        >
          <ClapperboardIcon
            className={cn(
              'text-slate-800/75',
              isSmall ? 'size-3.5' : isLarge ? 'size-9' : 'size-6',
            )}
          />
          {!isSmall && (
            <>
              <span
                className={cn(
                  'mt-1.5 font-bold tracking-[0.14em] text-slate-700 uppercase',
                  isLarge ? 'text-xs' : 'text-[9px]',
                )}
              >
                {attachment.brand || 'Frame Konten'}
              </span>
              {attachment.slideIndex !== undefined && (
                <span
                  className={cn(
                    'mt-0.5 font-medium text-slate-600',
                    isLarge ? 'text-xs' : 'text-[9px]',
                  )}
                >
                  Slide {attachment.slideIndex + 1}
                </span>
              )}
            </>
          )}
        </div>
      )}

      {/* Vector Freehand Strokes */}
      {attachment.strokes.length > 0 && (
        <svg
          viewBox="0 0 100 177.78"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 z-10 h-full w-full"
        >
          {attachment.strokes.map((stroke) => (
            <path
              key={stroke.id}
              d={buildSmoothSvgPath(stroke.points)}
              fill="none"
              stroke={stroke.color}
              strokeWidth={(stroke.width ?? 1.8) * (isLarge ? 1.15 : 1.5)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </svg>
      )}

      {/* Styled Text Tags */}
      {attachment.texts.map((item) => {
        const styleColors = textTagColors(item.color, item.transparentBg)
        return (
          <span
            key={item.id}
            style={{
              left: `${item.x}%`,
              top: `${(item.y / 177.78) * 100}%`,
              ...styleColors,
            }}
            className={cn(
              'pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border whitespace-nowrap',
              item.bold ? 'font-bold' : 'font-normal',
              isSmall
                ? 'px-1 py-0 text-[5px]'
                : isLarge
                  ? 'max-w-[92%] truncate px-3 py-1 text-xs shadow-md'
                  : 'max-w-[92%] truncate px-1.5 py-0.5 text-[8px]',
            )}
          >
            {item.text}
          </span>
        )
      })}

      {!isSmall && !(isLarge && attachment.mediaKind === 'video') && (
        <div className="pointer-events-none absolute inset-x-1.5 bottom-1.5 z-20 flex items-center justify-between rounded-lg bg-slate-950/68 px-2 py-0.5 text-[9.5px] font-semibold text-white backdrop-blur-md">
          <span>V{attachment.revisionSequence}</span>
          <span>{badgeText}</span>
        </div>
      )}
    </div>
  )

  if (onOpen && size === 'bubble') {
    const openLabel = isGallery
      ? `Buka ${attachment.mediaKind === 'video' ? 'lampiran video' : 'lampiran foto'} V${attachment.revisionSequence}`
      : `Perbesar lampiran frame V${attachment.revisionSequence}`
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onOpen()
        }}
        aria-label={openLabel}
        className="cs-pressable block rounded-2xl text-left focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:outline-none"
      >
        {content}
      </button>
    )
  }

  return content
}

export function DiscussionAttachmentLightbox({
  attachment,
  onClose,
}: {
  attachment: DiscussionFrameAttachment | null
  onClose: () => void
}) {
  useEffect(() => {
    if (!attachment) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [attachment, onClose])

  if (!attachment || typeof document === 'undefined') return null

  const isGallery = isGalleryDiscussionAttachment(attachment)
  const titleLabel = isGallery
    ? `${attachment.mediaKind === 'video' ? 'Lampiran Video' : 'Lampiran Foto'} · V${attachment.revisionSequence}`
    : `Lampiran Frame · V${attachment.revisionSequence}${attachment.timestampLabel ? ` · ${attachment.timestampLabel}` : ''}`

  // Portal to <body>: transformed ancestors (desktop discussion panel, mobile
  // drag sheet) would otherwise become the containing block of `fixed`.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={titleLabel}
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/65 backdrop-blur-sm"
      />
      <div className="cs-msg-live relative z-10 flex flex-col items-center gap-3">
        <div className="flex w-full items-center justify-between gap-2 px-1">
          <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md">
            {titleLabel}
          </span>
          <div className="flex items-center gap-1.5">
            {attachment.sourceUrl && (
              <a
                href={attachment.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="cs-pressable inline-flex h-8 items-center gap-1.5 rounded-full bg-white/15 px-3 text-xs font-semibold text-white backdrop-blur-md hover:bg-white/25"
              >
                <span>Drive</span>
                <ExternalLinkIcon className="size-3.5" />
              </a>
            )}
            <button
              type="button"
              aria-label="Tutup lampiran frame"
              onClick={onClose}
              className="cs-pressable flex size-8 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md hover:bg-white/25"
            >
              <XIcon className="size-4" />
            </button>
          </div>
        </div>
        <DiscussionFrameAttachmentCard attachment={attachment} size="lightbox" />
      </div>
    </div>,
    document.body,
  )
}

function StageMediaSlide({
  item,
  videoRef,
}: {
  item: CreatorSpacePreviewMedia
  videoRef: React.RefObject<HTMLVideoElement | null>
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [retry, setRetry] = useState(0)

  if (item.sourceUrl) {
    return (
      <DrivePreview
        key={`${item.url}:${retry}`}
        src={item.url}
        sourceUrl={item.sourceUrl}
        title={item.name}
      />
    )
  }

  if (state === 'error') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-slate-900/90 px-4 text-center text-white">
        <p className="text-xs text-white/80">Media tidak dapat dimuat.</p>
        <button
          type="button"
          onClick={() => {
            setRetry((v) => v + 1)
            setState('loading')
          }}
          className="cs-pressable rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-950 shadow-sm"
        >
          Coba lagi
        </button>
      </div>
    )
  }

  return (
    <div className="relative h-full w-full bg-slate-950">
      {state === 'loading' && (
        <Skeleton
          aria-label="Memuat media…"
          className="absolute inset-0 h-full w-full bg-slate-800/60"
        />
      )}
      {item.kind === 'photo' ? (
        <Image
          key={retry}
          src={item.url}
          alt={item.name}
          fill
          unoptimized
          sizes="(max-width: 768px) 100vw, 460px"
          className="object-contain"
          onLoad={() => setState('ready')}
          onError={() => setState('error')}
        />
      ) : (
        <video
          ref={videoRef}
          key={retry}
          src={item.url}
          aria-label={item.name}
          controls
          playsInline
          preload="metadata"
          className="relative h-full w-full object-contain"
          onLoadedData={() => setState('ready')}
          onError={() => setState('error')}
        />
      )}
    </div>
  )
}

export function CreatorSpaceLiquidStage({
  submission,
  revisions,
  activeRevision,
  detailLoading,
  detailError,
  onRetryDetail,
  allowAnnotate,
  discussionOpen,
  unreadCount,
  variant = 'desktop',
  onSelectRevision,
  onOpenDiscussion,
  onCloseStage,
  onAttachFrameToChat,
}: {
  submission: CreatorSpaceSubmissionView
  revisions: readonly CreatorSpaceRevisionDetail[]
  activeRevision: CreatorSpaceRevisionDetail | null
  detailLoading: boolean
  detailError: string
  onRetryDetail: () => void
  allowAnnotate: boolean
  discussionOpen: boolean
  unreadCount: number
  variant?: 'desktop' | 'mobile-full'
  onSelectRevision: (revisionId: string) => void
  onOpenDiscussion: () => void
  onCloseStage: () => void
  onAttachFrameToChat: (attachment: DiscussionFrameAttachment) => void
}) {
  const canAnnotate = discussionOpen && allowAnnotate
  const [slideIndex, setSlideIndex] = useState(0)
  const [toolMode, setToolMode] = useState<'none' | 'draw'>('none')
  const [brushColor, setBrushColor] = useState<string>(DRAW_COLORS[0].value)
  const [brushWidth, setBrushWidth] = useState<number>(BRUSH_SIZES[1].strokeWidth)
  const [textBold, setTextBold] = useState(true)
  const [textTransparentBg, setTextTransparentBg] = useState(false)
  const [strokes, setStrokes] = useState<DiscussionStroke[]>([])
  const [activeStroke, setActiveStroke] = useState<DiscussionStroke | null>(null)
  const [selectedStrokeId, setSelectedStrokeId] = useState<string | null>(null)
  const [texts, setTexts] = useState<DiscussionTextAnnotation[]>([])
  const [editingTextId, setEditingTextId] = useState<string | null>(null)
  const [draggingTextId, setDraggingTextId] = useState<string | null>(null)
  const [historyKinds, setHistoryKinds] = useState<Array<'stroke' | 'text'>>([])

  const frameRef = useRef<HTMLDivElement>(null)
  const videoElRef = useRef<HTMLVideoElement | null>(null)
  const activeTextInputRef = useRef<HTMLInputElement>(null)
  const drawPointerIdRef = useRef<number | null>(null)

  const strokeDragRef = useRef<{
    pointerId: number
    id: string
    startX: number
    startY: number
    origPoints: DiscussionStrokePoint[]
    moved: boolean
  } | null>(null)

  const textGestureRef = useRef<{
    pointerId: number
    id: string
    startX: number
    startY: number
    origX: number
    origY: number
    moved: boolean
  } | null>(null)

  useEffect(() => {
    setSlideIndex(0)
  }, [submission.id, activeRevision?.id])

  useEffect(() => {
    setStrokes([])
    setTexts([])
    setHistoryKinds([])
    setActiveStroke(null)
    setSelectedStrokeId(null)
    setToolMode('none')
    setEditingTextId(null)
  }, [submission.id, activeRevision?.id, slideIndex, canAnnotate])

  useEffect(() => {
    if (editingTextId) {
      requestAnimationFrame(() => activeTextInputRef.current?.focus())
    }
  }, [editingTextId])

  const mediaList = activeRevision?.media ?? []
  const currentMedia = mediaList[slideIndex] ?? null
  let fallbackDriveSrc: string | null = null
  try {
    if (activeRevision && mediaList.length === 0) {
      fallbackDriveSrc = drivePreviewUrl(activeRevision.driveUrl)
    }
  } catch {
    fallbackDriveSrc = null
  }
  const externalDriveHref =
    currentMedia?.sourceUrl ?? activeRevision?.driveUrl ?? submission.driveUrl
  const validExternalDriveHref =
    externalDriveHref && /^https:\/\//i.test(externalDriveHref)
      ? externalDriveHref
      : null

  const finalizeEmptyTexts = (keepId: string | null) => {
    setTexts((prev) =>
      prev.filter((t) => t.id === keepId || t.text.trim().length > 0),
    )
  }

  const normalizedPoint = (clientX: number, clientY: number) => {
    const rect = frameRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 50, y: 88 }
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100))
    const y = Math.max(
      0,
      Math.min(177.78, ((clientY - rect.top) / rect.height) * 177.78),
    )
    return { x, y }
  }

  const selectColor = (color: string) => {
    setBrushColor(color)
    if (editingTextId) {
      setTexts((prev) =>
        prev.map((t) => (t.id === editingTextId ? { ...t, color } : t)),
      )
      requestAnimationFrame(() => activeTextInputRef.current?.focus())
    } else if (selectedStrokeId) {
      setStrokes((prev) =>
        prev.map((s) => (s.id === selectedStrokeId ? { ...s, color } : s)),
      )
    }
  }

  const toggleBoldStyle = () => {
    const next = !textBold
    setTextBold(next)
    if (editingTextId) {
      setTexts((prev) =>
        prev.map((t) => (t.id === editingTextId ? { ...t, bold: next } : t)),
      )
      requestAnimationFrame(() => activeTextInputRef.current?.focus())
    }
  }

  const toggleTransparentStyle = () => {
    const next = !textTransparentBg
    setTextTransparentBg(next)
    if (editingTextId) {
      setTexts((prev) =>
        prev.map((t) =>
          t.id === editingTextId ? { ...t, transparentBg: next } : t,
        ),
      )
      requestAnimationFrame(() => activeTextInputRef.current?.focus())
    }
  }

  const spawnInlineTextTag = () => {
    if (!canAnnotate) return
    videoElRef.current?.pause()
    setToolMode('none')
    setSelectedStrokeId(null)
    finalizeEmptyTexts(null)
    const id = `txt-${Date.now()}`
    const offset = (texts.length % 4) * 9 - 9
    setTexts((prev) => [
      ...prev,
      {
        id,
        x: 50,
        y: 84 + offset,
        text: '',
        color: brushColor,
        bold: textBold,
        transparentBg: textTransparentBg,
      },
    ])
    setHistoryKinds((h) => [...h, 'text'])
    setEditingTextId(id)
  }

  const handleUndo = () => {
    if (historyKinds.length === 0) {
      if (strokes.length > 0) setStrokes((s) => s.slice(0, -1))
      else if (texts.length > 0) setTexts((t) => t.slice(0, -1))
      return
    }
    const lastKind = historyKinds[historyKinds.length - 1]
    setHistoryKinds((h) => h.slice(0, -1))
    if (lastKind === 'stroke' && strokes.length > 0) {
      setStrokes((s) => s.slice(0, -1))
      setSelectedStrokeId(null)
    } else if (texts.length > 0) {
      setTexts((t) => t.slice(0, -1))
      setEditingTextId(null)
    }
  }

  const handleSendToChat = () => {
    if (!activeRevision) return
    const validTexts = texts.filter((t) => t.text.trim().length > 0)
    const allStrokes = activeStroke ? [...strokes, activeStroke] : strokes
    const isDriveEmbed = Boolean(currentMedia?.sourceUrl || !currentMedia)
    const mediaKind: 'photo' | 'video' | 'drive' = isDriveEmbed
      ? 'drive'
      : currentMedia.kind
    const videoTime =
      mediaKind === 'video' && videoElRef.current
        ? videoElRef.current.currentTime
        : null
    const driveFileId = isDriveEmbed
      ? driveFileIdFromUrl(currentMedia?.sourceUrl ?? externalDriveHref)
      : null
    const mediaUrl = isDriveEmbed
      ? driveFileId
        ? driveThumbnailUrl(driveFileId)
        : undefined
      : currentMedia
        ? videoTime !== null && Number.isFinite(videoTime) && videoTime > 0
          ? `${currentMedia.url}#t=${videoTime.toFixed(2)}`
          : currentMedia.url
        : undefined
    const timestampLabel =
      videoTime !== null
        ? formatMediaTimestamp(videoTime)
        : mediaList.length > 1
          ? `Slide ${slideIndex + 1}`
          : 'Frame'

    onAttachFrameToChat({
      format: 'creator-space-attachment-v1',
      revisionSequence: activeRevision.sequence,
      ...(mediaList.length > 1 ? { slideIndex } : {}),
      timestampLabel,
      mediaKind,
      ...(mediaUrl ? { mediaUrl } : {}),
      ...(externalDriveHref?.startsWith('https://drive.google.com/')
        ? { sourceUrl: externalDriveHref }
        : {}),
      brand: submission.brand,
      strokes: allStrokes,
      texts: validTexts,
    })

    setStrokes([])
    setTexts([])
    setHistoryKinds([])
    setActiveStroke(null)
    setSelectedStrokeId(null)
    setToolMode('none')
    setEditingTextId(null)
  }

  const onOverlayPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-player-control]')) return
    if (e.button !== 0) return

    if (editingTextId !== null) {
      finalizeEmptyTexts(null)
      setEditingTextId(null)
      return
    }

    const pt = normalizedPoint(e.clientX, e.clientY)

    if (canAnnotate && toolMode === 'draw') {
      drawPointerIdRef.current = e.pointerId
      videoElRef.current?.pause()
      setSelectedStrokeId(null)
      setActiveStroke({
        id: `st-${Date.now()}`,
        color: brushColor,
        width: brushWidth,
        points: [pt],
      })
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
      return
    }

    if (canAnnotate && strokes.length > 0) {
      const hitId = findNearestStrokeId(strokes, pt.x, pt.y)
      if (hitId) {
        setSelectedStrokeId(hitId)
        videoElRef.current?.pause()
        return
      }
    }

    if (selectedStrokeId !== null) {
      setSelectedStrokeId(null)
    }
  }

  const onOverlayPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (
      strokeDragRef.current &&
      strokeDragRef.current.pointerId === e.pointerId
    ) {
      const drag = strokeDragRef.current
      const rect = frameRef.current?.getBoundingClientRect()
      if (!rect || rect.width <= 0 || rect.height <= 0) return
      const dxPx = e.clientX - drag.startX
      const dyPx = e.clientY - drag.startY
      if (!drag.moved && Math.hypot(dxPx, dyPx) >= 3) drag.moved = true
      if (drag.moved) {
        const dxNorm = (dxPx / rect.width) * 100
        const dyNorm = (dyPx / rect.height) * 177.78
        setStrokes((prev) =>
          prev.map((s) =>
            s.id === drag.id
              ? {
                  ...s,
                  points: drag.origPoints.map((p) => ({
                    x: Math.max(1, Math.min(99, p.x + dxNorm)),
                    y: Math.max(1, Math.min(176.78, p.y + dyNorm)),
                  })),
                }
              : s,
          ),
        )
      }
      return
    }

    if (
      textGestureRef.current &&
      textGestureRef.current.pointerId === e.pointerId
    ) {
      const g = textGestureRef.current
      const rect = frameRef.current?.getBoundingClientRect()
      if (!rect || rect.width <= 0 || rect.height <= 0) return
      const dxPx = e.clientX - g.startX
      const dyPx = e.clientY - g.startY
      if (!g.moved && Math.hypot(dxPx, dyPx) >= 4) {
        g.moved = true
        setDraggingTextId(g.id)
      }
      if (g.moved) {
        const nextX = Math.max(
          10,
          Math.min(90, g.origX + (dxPx / rect.width) * 100),
        )
        const nextY = Math.max(
          18,
          Math.min(158, g.origY + (dyPx / rect.height) * 177.78),
        )
        setTexts((prev) =>
          prev.map((t) => (t.id === g.id ? { ...t, x: nextX, y: nextY } : t)),
        )
      }
      return
    }

    if (drawPointerIdRef.current === e.pointerId) {
      const pt = normalizedPoint(e.clientX, e.clientY)
      setActiveStroke((prev) =>
        prev ? { ...prev, points: [...prev.points, pt] } : null,
      )
    }
  }

  const onOverlayPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (
      strokeDragRef.current &&
      strokeDragRef.current.pointerId === e.pointerId
    ) {
      strokeDragRef.current = null
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
      return
    }

    if (
      textGestureRef.current &&
      textGestureRef.current.pointerId === e.pointerId
    ) {
      const g = textGestureRef.current
      textGestureRef.current = null
      setDraggingTextId(null)
      if (!g.moved && canAnnotate) {
        const item = texts.find((t) => t.id === g.id)
        if (item) {
          setBrushColor(item.color)
          setTextBold(item.bold)
          setTextTransparentBg(item.transparentBg)
        }
        setEditingTextId(g.id)
      }
      return
    }

    if (drawPointerIdRef.current === e.pointerId) {
      drawPointerIdRef.current = null
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
      if (activeStroke) {
        setStrokes((prev) => [...prev, activeStroke])
        setHistoryKinds((h) => [...h, 'stroke'])
        setActiveStroke(null)
      }
    }
  }

  const allRenderedStrokes = activeStroke ? [...strokes, activeStroke] : strokes
  const validTextCount = texts.filter((t) => t.text.trim().length > 0).length
  const annotationCount = allRenderedStrokes.length + validTextCount
  const isTextActive = editingTextId !== null
  const selectedStroke =
    strokes.find((s) => s.id === selectedStrokeId) ?? null
  const selectedBounds = selectedStroke
    ? getStrokeBoundsPercent(selectedStroke)
    : null

  const overlayCapturesPointers =
    canAnnotate &&
    (toolMode === 'draw' ||
      isTextActive ||
      selectedStrokeId !== null ||
      draggingTextId !== null)

  return (
    <section
      aria-label={`Preview media ${submission.submissionCode}`}
      className={cn(
        variant === 'desktop'
          ? cn(
              'cs-drawer-side-enter ml-3.5 flex h-full w-auto aspect-[9/16] shrink-0 items-stretch justify-center transition-[width] duration-300 xl:ml-4 2xl:ml-5',
              discussionOpen ? 'max-w-[35vw]' : 'max-w-[44vw]',
            )
          : 'relative flex h-full w-full items-center justify-center',
      )}
    >
      <div
        ref={frameRef}
        data-prevent-auto-reload={
          strokes.length > 0 ||
          texts.length > 0 ||
          activeStroke !== null ||
          toolMode !== 'none' ||
          editingTextId !== null
            ? 'true'
            : undefined
        }
        style={{
          boxShadow:
            '0 26px 60px -12px rgba(15, 23, 42, 0.24), inset 0 0 0 1.5px rgba(255, 255, 255, 0.85)',
        }}
        className={cn(
          'cs-media-stage relative flex h-full w-full flex-col justify-between overflow-hidden bg-slate-950 select-none',
          variant === 'desktop' ? 'rounded-[30px]' : 'rounded-[28px]',
        )}
      >
        {/* REAL MEDIA LAYER (Video / Photo / Carousel / Google Drive Preview) */}
        <div className="absolute inset-0 z-0 overflow-hidden">
          {detailError ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center text-white">
              <p className="text-xs text-white/80">{detailError}</p>
              <button
                type="button"
                onClick={onRetryDetail}
                aria-label="Coba muat ulang detail kiriman"
                className="cs-pressable rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-zinc-950 shadow-sm"
              >
                Coba lagi
              </button>
            </div>
          ) : detailLoading || !activeRevision ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-white/75">
              <Skeleton className="absolute inset-0 h-full w-full bg-slate-800/55" />
              <span className="relative z-10 text-xs font-medium">
                Memuat versi kiriman…
              </span>
            </div>
          ) : currentMedia ? (
            <StageMediaSlide
              key={`${submission.id}:${activeRevision.id}:${slideIndex}`}
              item={currentMedia}
              videoRef={videoElRef}
            />
          ) : fallbackDriveSrc ? (
            <DrivePreview
              key={`${submission.id}:${activeRevision.id}`}
              src={fallbackDriveSrc}
              sourceUrl={activeRevision.driveUrl}
              title={`Preview ${submission.title} versi ${activeRevision.sequence}`}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center px-6 text-center text-xs text-white/75">
              Preview tidak tersedia; periksa link file Google Drive.
            </div>
          )}
        </div>

        {/* Subtle Top & Bottom Gradient Scrims so Floating Liquid Controls Stay Legible */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-20 bg-linear-to-b from-slate-950/45 via-slate-950/12 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-28 bg-linear-to-t from-slate-950/65 via-slate-950/22 to-transparent"
        />

        {/* INTERACTIVE ANNOTATION CAPTURE LAYER (Only intercepts pointers when actively drawing / editing so video & Drive controls work natively!) */}
        <div
          onPointerDown={onOverlayPointerDown}
          onPointerMove={onOverlayPointerMove}
          onPointerUp={onOverlayPointerUp}
          onPointerCancel={onOverlayPointerUp}
          className={cn(
            'absolute inset-0 z-20 touch-none',
            overlayCapturesPointers
              ? toolMode === 'draw'
                ? 'pointer-events-auto cursor-crosshair'
                : 'pointer-events-auto cursor-default'
              : 'pointer-events-none',
          )}
        />

        {/* Freehand SVG Strokes (clickable when `canAnnotate` so strokes can be selected/dragged/deleted) */}
        {allRenderedStrokes.length > 0 && (
          <svg
            viewBox="0 0 100 177.78"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 z-22 h-full w-full"
          >
            {allRenderedStrokes.map((stroke) => (
              <path
                key={stroke.id}
                d={buildSmoothSvgPath(stroke.points)}
                fill="none"
                stroke={stroke.color}
                strokeWidth={stroke.width ?? 1.85}
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{
                  pointerEvents: canAnnotate && toolMode === 'none' ? 'stroke' : 'none',
                  cursor: canAnnotate && toolMode === 'none' ? 'pointer' : undefined,
                }}
                onClick={(e) => {
                  if (!canAnnotate || toolMode !== 'none') return
                  e.stopPropagation()
                  setSelectedStrokeId(stroke.id)
                }}
              />
            ))}
          </svg>
        )}

        {/* Selected Stroke Drag Box + Delete Trash */}
        {selectedStroke && selectedBounds && (
          <div
            data-player-control
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('button')) return
              e.stopPropagation()
              if (e.button !== 0 || !frameRef.current) return
              strokeDragRef.current = {
                pointerId: e.pointerId,
                id: selectedStroke.id,
                startX: e.clientX,
                startY: e.clientY,
                origPoints: selectedStroke.points.map((p) => ({ ...p })),
                moved: false,
              }
              try {
                frameRef.current.setPointerCapture(e.pointerId)
              } catch {
                /* ignore */
              }
            }}
            onPointerMove={onOverlayPointerMove}
            onPointerUp={onOverlayPointerUp}
            style={{
              left: `${selectedBounds.left}%`,
              top: `${selectedBounds.top}%`,
              width: `${selectedBounds.width}%`,
              height: `${selectedBounds.height}%`,
            }}
            className="cs-msg-live pointer-events-auto absolute z-30 cursor-grab rounded-xl border border-dashed border-white/85 bg-white/[0.06] active:cursor-grabbing"
          >
            <button
              type="button"
              data-player-control
              aria-label="Hapus coretan terpilih"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                setStrokes((prev) =>
                  prev.filter((s) => s.id !== selectedStroke.id),
                )
                setSelectedStrokeId(null)
              }}
              className="cs-pressable absolute -top-2.5 -right-2.5 flex size-6 items-center justify-center rounded-full border border-white/45 bg-rose-600 text-white shadow-md hover:bg-rose-700"
            >
              <Trash2Icon className="size-3" />
            </button>
          </div>
        )}

        {/* Draggable & Inline-Editable Text Tags */}
        {texts.map((item) => {
          const isEditing = editingTextId === item.id
          const isDragging = draggingTextId === item.id
          const styleColors = textTagColors(item.color, item.transparentBg)

          return (
            <div
              key={item.id}
              data-player-control
              style={{
                left: `${item.x}%`,
                top: `${(item.y / 177.78) * 100}%`,
                transition: isDragging ? 'none' : 'transform 140ms ease',
              }}
              onPointerDown={(e) => {
                if (isEditing) return
                e.stopPropagation()
                if (e.button !== 0) return
                textGestureRef.current = {
                  pointerId: e.pointerId,
                  id: item.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: item.x,
                  origY: item.y,
                  moved: false,
                }
                try {
                  e.currentTarget.setPointerCapture(e.pointerId)
                } catch {
                  /* ignore */
                }
              }}
              onPointerMove={onOverlayPointerMove}
              onPointerUp={onOverlayPointerUp}
              className={cn(
                'pointer-events-auto absolute z-30 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1',
                !isEditing && 'cursor-grab active:cursor-grabbing',
                isDragging && 'scale-105',
              )}
            >
              {isEditing ? (
                <input
                  ref={activeTextInputRef}
                  type="text"
                  value={item.text}
                  placeholder="Ketik teks..."
                  aria-label="Edit teks anotasi pada frame"
                  onChange={(e) => {
                    const val = e.target.value
                    setTexts((prev) =>
                      prev.map((t) =>
                        t.id === item.id ? { ...t, text: val } : t,
                      ),
                    )
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Escape') {
                      e.preventDefault()
                      finalizeEmptyTexts(null)
                      setEditingTextId(null)
                    }
                  }}
                  style={{
                    ...styleColors,
                    width: `${Math.min(250, Math.max(106, (item.text.length + 2) * 8.5))}px`,
                  }}
                  className={cn(
                    'cs-composer-input rounded-full border px-3 py-1 text-center text-[12.5px] shadow-xl outline-none placeholder:opacity-60',
                    item.bold ? 'font-bold' : 'font-normal',
                  )}
                />
              ) : (
                <span
                  style={styleColors}
                  className={cn(
                    'max-w-[230px] truncate rounded-full border px-3 py-1 text-[12.5px] shadow-lg',
                    item.bold ? 'font-bold' : 'font-normal',
                  )}
                >
                  {item.text}
                </span>
              )}

              {canAnnotate && (
                <button
                  type="button"
                  aria-label="Hapus teks anotasi"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    setTexts((prev) => prev.filter((t) => t.id !== item.id))
                    if (isEditing) setEditingTextId(null)
                  }}
                  className="cs-pressable flex size-5.5 shrink-0 items-center justify-center rounded-full border border-white/40 bg-slate-950/80 text-white shadow-md hover:bg-rose-600"
                >
                  <XIcon className="size-3" />
                </button>
              )}
            </div>
          )
        })}

        {/* Left-Middle Vertical Style Rail while Annotating */}
        {canAnnotate &&
          (toolMode === 'draw' || isTextActive || selectedStrokeId !== null) && (
            <div
              data-player-control
              className="cs-msg-live pointer-events-auto absolute top-1/2 left-3.5 z-35 flex -translate-y-1/2 flex-col items-center gap-2"
            >
              {toolMode === 'draw' && (
                <div
                  aria-label="Ukuran kuas pensil"
                  className="flex w-7 flex-col items-center gap-1 rounded-full border border-white/20 bg-slate-950/68 py-1.5 text-white shadow-md backdrop-blur-xl"
                >
                  {BRUSH_SIZES.map((s) => {
                    const active = brushWidth === s.strokeWidth
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-label={`Ukuran pensil ${s.label}`}
                        aria-pressed={active}
                        onClick={() => setBrushWidth(s.strokeWidth)}
                        className={cn(
                          'cs-pressable flex size-5 items-center justify-center rounded-full transition-colors',
                          active
                            ? 'bg-white/25 ring-1 ring-white/90'
                            : 'hover:bg-white/12',
                        )}
                      >
                        <span
                          style={{
                            width: `${s.dotPx}px`,
                            height: `${s.dotPx}px`,
                            backgroundColor: brushColor,
                          }}
                          className="rounded-full"
                        />
                      </button>
                    )
                  })}
                </div>
              )}

              {isTextActive && (
                <div className="flex w-7 flex-col items-center gap-1 rounded-full border border-white/20 bg-slate-950/68 py-1.5 text-white shadow-md backdrop-blur-xl">
                  <button
                    type="button"
                    aria-label="Teks tebal"
                    aria-pressed={textBold}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={toggleBoldStyle}
                    className={cn(
                      'cs-pressable flex size-5 items-center justify-center rounded-full transition-colors',
                      textBold
                        ? 'bg-white text-slate-950'
                        : 'text-white/80 hover:bg-white/15',
                    )}
                  >
                    <BoldIcon className="size-3 stroke-[2.6]" />
                  </button>
                  <button
                    type="button"
                    aria-label="Background teks transparan"
                    aria-pressed={textTransparentBg}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={toggleTransparentStyle}
                    className={cn(
                      'cs-pressable flex size-5 items-center justify-center rounded-full transition-colors',
                      textTransparentBg
                        ? 'bg-white text-slate-950'
                        : 'text-white/80 hover:bg-white/15',
                    )}
                  >
                    <SquareDashedIcon className="size-3" />
                  </button>
                </div>
              )}

              <div className="flex w-7 flex-col items-center gap-1.5 rounded-full border border-white/20 bg-slate-950/68 py-2 shadow-md backdrop-blur-xl">
                {DRAW_COLORS.map((c) => {
                  const active =
                    (isTextActive
                      ? texts.find((t) => t.id === editingTextId)?.color ??
                        brushColor
                      : selectedStroke?.color ?? brushColor) === c.value
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-label={`Warna ${c.label}`}
                      aria-pressed={active}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => selectColor(c.value)}
                      style={{ backgroundColor: c.value }}
                      className={cn(
                        'cs-pressable size-4 rounded-full border border-black/20 transition-transform',
                        active &&
                          'scale-120 ring-2 ring-white ring-offset-1 ring-offset-slate-950',
                      )}
                    />
                  )
                })}
              </div>
            </div>
          )}

        {/* TOP BAR:
            - Mobile (`variant === 'mobile-full'`): Matches prototype `UnifiedLiquidDrawer` — always shows `[Code]` (+ read-only `[V#]` badge when inside Discussion), and ONLY `[Minimize]` on right (when no unsent annotations).
            - Desktop (`variant === 'desktop'`): Shows `[Code]` (when Discussion closed) + interactive `LiquidVersionPill` + Close. */}
        <div
          data-player-control
          className="pointer-events-none relative z-30 flex items-center justify-between gap-2 p-3"
        >
          <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-1.5">
            {(variant === 'mobile-full' || !discussionOpen) && (
              <span className="inline-flex h-7 shrink-0 items-center rounded-full border border-white/60 bg-white/85 px-2.5 font-mono text-[11px] leading-none font-bold text-zinc-950 shadow-2xs backdrop-blur-md">
                {submission.submissionCode}
              </span>
            )}
            {variant === 'mobile-full' ? (
              discussionOpen &&
              activeRevision && (
                <span className="inline-flex h-7 shrink-0 items-center rounded-full border border-white/60 bg-white/85 px-2.5 text-[11px] leading-none font-bold text-zinc-950 shadow-2xs backdrop-blur-md">
                  V{activeRevision.sequence}
                </span>
              )
            ) : (
              <LiquidVersionPill
                revisions={revisions}
                activeRevisionId={activeRevision?.id ?? ''}
                onSelect={onSelectRevision}
                variant="preview"
              />
            )}
            {currentMedia?.changed && (
              <span className="hidden shrink-0 rounded-full border border-amber-300/40 bg-amber-400/90 px-2 py-0.5 text-[10px] font-bold text-zinc-950 shadow-2xs sm:inline-flex">
                Hasil revisi
              </span>
            )}
          </div>

          <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
            {(variant !== 'mobile-full' ||
              (annotationCount === 0 &&
                toolMode === 'none' &&
                !isTextActive)) && (
              <button
                type="button"
                data-player-control
                onClick={onCloseStage}
                aria-label="Tutup preview"
                title={
                  variant === 'mobile-full' ? 'Perkecil player' : 'Tutup preview'
                }
                className="cs-pressable flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-slate-950/92 text-white shadow-sm backdrop-blur-md hover:bg-slate-900"
              >
                {variant === 'mobile-full' ? (
                  <Minimize2Icon className="size-4" />
                ) : (
                  <XIcon className="size-4" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* CAROUSEL SLIDE ARROWS (Only when revision has multiple slides) */}
        {mediaList.length > 1 && (
          <div
            data-player-control
            aria-label="Navigasi carousel"
            className="pointer-events-none relative z-30 flex items-center justify-between px-2.5"
          >
            <button
              type="button"
              disabled={slideIndex === 0}
              aria-label="Media sebelumnya"
              onClick={(e) => {
                e.stopPropagation()
                setSlideIndex((i) => Math.max(0, i - 1))
              }}
              className="cs-pressable pointer-events-auto flex size-8 items-center justify-center rounded-full border border-white/30 bg-slate-950/60 text-white shadow-md backdrop-blur-md hover:bg-slate-950/85 disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronLeftIcon className="size-4" />
            </button>

            <span
              role="status"
              className="pointer-events-auto rounded-full border border-white/25 bg-slate-950/60 px-2.5 py-0.5 text-[10.5px] font-semibold text-white tabular-nums backdrop-blur-md"
            >
              {slideIndex === 0 ? 'Cover' : `Slide ${slideIndex + 1}`} ·{' '}
              {slideIndex + 1}/{mediaList.length}
            </span>

            <button
              type="button"
              disabled={slideIndex >= mediaList.length - 1}
              aria-label="Media berikutnya"
              onClick={(e) => {
                e.stopPropagation()
                setSlideIndex((i) => Math.min(mediaList.length - 1, i + 1))
              }}
              className="cs-pressable pointer-events-auto flex size-8 items-center justify-center rounded-full border border-white/30 bg-slate-950/60 text-white shadow-md backdrop-blur-md hover:bg-slate-950/85 disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronRightIcon className="size-4" />
            </button>
          </div>
        )}

        {/* BOTTOM BAR:
            - When `!discussionOpen`: `[Drive ↗]` on left, `[💬 Diskusi]` on right!
            - When `discussionOpen && allowAnnotate`: `[Undo]` + `[✏️]` + `[T]` on left (no Drive button), `[Tangkap Frame ↑]` on right!
            - When `discussionOpen && !allowAnnotate`: `Arsip versi` badge on left */}
        <div
          data-player-control
          className="pointer-events-none relative z-30 flex w-full items-end justify-between gap-2 px-3.5 pb-4"
        >
          {canAnnotate ? (
            <div className="pointer-events-auto flex flex-col items-start gap-2">
              {annotationCount > 0 && (
                <button
                  type="button"
                  onClick={handleUndo}
                  aria-label="Undo anotasi terakhir"
                  title="Undo"
                  className="cs-msg-live cs-pressable flex size-8 items-center justify-center rounded-full border border-white/25 bg-slate-950/60 text-white shadow-md backdrop-blur-xl hover:bg-slate-950/85"
                >
                  <Undo2Icon className="size-3.5" />
                </button>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={
                    toolMode === 'draw' ? 'Selesai mencoret' : 'Mulai coret-coret'
                  }
                  aria-pressed={toolMode === 'draw'}
                  onClick={() => {
                    finalizeEmptyTexts(null)
                    setEditingTextId(null)
                    setSelectedStrokeId(null)
                    setToolMode((prev) => {
                      const next = prev === 'draw' ? 'none' : 'draw'
                      if (next === 'draw') videoElRef.current?.pause()
                      return next
                    })
                  }}
                  className={cn(
                    'cs-pressable flex size-8 items-center justify-center rounded-full border shadow-md backdrop-blur-xl',
                    toolMode === 'draw'
                      ? 'border-white bg-white text-slate-950'
                      : 'border-white/25 bg-slate-950/60 text-white hover:bg-slate-950/80',
                  )}
                >
                  <PencilIcon className="size-3.5" />
                </button>

                <button
                  type="button"
                  aria-label="Tambah teks pada frame"
                  aria-pressed={isTextActive}
                  onClick={spawnInlineTextTag}
                  className={cn(
                    'cs-pressable flex size-8 items-center justify-center rounded-full border shadow-md backdrop-blur-xl',
                    isTextActive
                      ? 'border-white bg-white text-slate-950'
                      : 'border-white/25 bg-slate-950/60 text-white hover:bg-slate-950/80',
                  )}
                >
                  <TypeIcon className="size-3.5" />
                </button>
              </div>
            </div>
          ) : discussionOpen && activeRevision ? (
            <span className="pointer-events-auto rounded-full border border-white/25 bg-slate-950/55 px-2.5 py-1 text-[10.5px] font-medium text-white/90 backdrop-blur-md">
              V{activeRevision.sequence} · Arsip versi
            </span>
          ) : variant === 'mobile-full' && !discussionOpen ? (
            <div className="pointer-events-auto flex min-w-0 items-center gap-1.5">
              {validExternalDriveHref && (
                <a
                  href={validExternalDriveHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Buka di Google Drive"
                  title="Buka di Google Drive"
                  className="cs-pressable inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/25 bg-slate-950/60 px-2.5 text-[11.5px] font-semibold text-white shadow-md backdrop-blur-xl hover:bg-slate-950/80"
                >
                  <span>Drive</span>
                  <ExternalLinkIcon className="size-3.5" />
                </a>
              )}
              <LiquidVersionPill
                revisions={revisions}
                activeRevisionId={activeRevision?.id ?? ''}
                onSelect={onSelectRevision}
                variant="preview"
              />
            </div>
          ) : validExternalDriveHref ? (
            <a
              href={validExternalDriveHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Buka di Google Drive"
              title="Buka di Google Drive"
              className="cs-pressable pointer-events-auto inline-flex h-8.5 items-center gap-1.5 rounded-full border border-white/25 bg-slate-950/60 px-3 text-[12px] font-semibold text-white shadow-md backdrop-blur-xl hover:bg-slate-950/80"
            >
              <span>Drive</span>
              <ExternalLinkIcon className="size-3.5" />
            </a>
          ) : (
            <span aria-hidden="true" />
          )}

          {!discussionOpen ? (
            <button
              type="button"
              onClick={onOpenDiscussion}
              className="cs-pressable pointer-events-auto relative inline-flex h-8.5 items-center gap-1.5 rounded-full border border-white/90 bg-white px-3.5 text-[12px] font-semibold text-slate-950 shadow-md hover:bg-slate-50"
            >
              <MessageCircleIcon className="size-3.5 stroke-[2.2]" />
              <span>Diskusi</span>
              {unreadCount > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9.5px] leading-none font-bold text-white">
                  {unreadCount}
                </span>
              )}
            </button>
          ) : canAnnotate ? (
            <button
              type="button"
              onClick={handleSendToChat}
              className="cs-pressable pointer-events-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/90 bg-white px-3 text-[11.5px] font-semibold whitespace-nowrap text-slate-950 shadow-md hover:bg-slate-50"
            >
              <span>{annotationCount > 0 ? 'Lampirkan' : 'Tangkap Frame'}</span>
              {annotationCount > 0 && (
                <span className="rounded-full bg-slate-900/10 px-1.5 py-0 text-[9.5px] font-bold text-slate-700">
                  {annotationCount}
                </span>
              )}
              <ArrowUpIcon className="size-3 stroke-[2.4]" />
            </button>
          ) : null}
        </div>
      </div>
    </section>
  )
}
