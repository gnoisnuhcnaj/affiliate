import { safeMediaObjectKey } from './media-object-key'

export interface CreatorSpaceMediaItem { sourceFileId: string; name: string; key: string; kind: 'photo' | 'video'; mime: string; extension: string; size: number }
export type CreatorSpaceMediaSnapshot =
  | { format: 'creator-space-media-v1'; sourceUrl: string; media: CreatorSpaceMediaItem[] }
  | { format: 'creator-space-media-v2'; sourceUrl: string; media: CreatorSpaceMediaItem[] }
  | { format: 'creator-space-links-v1'; sourceUrl: string; media: CreatorSpaceMediaItem[] }

export function parseCreatorSpaceMediaSnapshot(value: unknown): CreatorSpaceMediaSnapshot | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if ((row.format !== 'creator-space-media-v1' && row.format !== 'creator-space-media-v2' && row.format !== 'creator-space-links-v1') || typeof row.sourceUrl !== 'string' || !Array.isArray(row.media)) return null
  const formatVersion = row.format
  if (row.media.length < (formatVersion === 'creator-space-media-v1' ? 2 : 1) || row.media.length > 20) return null
  if (formatVersion !== 'creator-space-media-v1') {
    let sourceUrl: string
    try { sourceUrl = canonicalDriveFileUrl(row.sourceUrl) } catch { return null }
    const sourceFileId = /^https:\/\/drive\.google\.com\/file\/d\/([^/]+)\/view$/.exec(sourceUrl)?.[1]
    const first = row.media[0] as Record<string, unknown> | undefined
    if (sourceUrl !== row.sourceUrl || !sourceFileId || first?.sourceFileId !== sourceFileId) return null
  }
  const media: CreatorSpaceMediaItem[] = []
  const ids = new Set<string>(), keys = new Set<string>()
  const formats: Record<string, { kind: 'photo' | 'video'; mime: string; maxBytes: number }> = {
    jpg: { kind: 'photo', mime: 'image/jpeg', maxBytes: 10 * 1024 * 1024 },
    png: { kind: 'photo', mime: 'image/png', maxBytes: 10 * 1024 * 1024 },
    webp: { kind: 'photo', mime: 'image/webp', maxBytes: 10 * 1024 * 1024 },
    mp4: { kind: 'video', mime: 'video/mp4', maxBytes: 500 * 1024 * 1024 },
  }
  for (const [index, entry] of row.media.entries()) {
    if (!entry || typeof entry !== 'object') return null
    const item = entry as Record<string, unknown>
    if (typeof item.sourceFileId !== 'string' || !/^[A-Za-z0-9_-]{8,200}$/.test(item.sourceFileId) || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 1000 || typeof item.key !== 'string' || typeof item.kind !== 'string' || typeof item.mime !== 'string' || typeof item.extension !== 'string' || typeof item.size !== 'number' || !Number.isSafeInteger(item.size) || item.size <= 0) return null
    const format = formats[item.extension]
    const sequence = formatVersion !== 'creator-space-media-v1' || new RegExp(`^${String(index + 1).padStart(2, '0')}-`).test(item.name)
    if (!format || format.kind !== item.kind || format.mime !== item.mime || item.size > format.maxBytes || !sequence || (formatVersion === 'creator-space-links-v1' ? item.key !== '' : !safeMediaObjectKey(item.key) || !item.key.startsWith('staging/') || keys.has(item.key)) || ids.has(item.sourceFileId)) return null
    ids.add(item.sourceFileId)
    keys.add(item.key)
    media.push({ sourceFileId: item.sourceFileId, name: item.name, key: item.key, kind: item.kind as 'photo' | 'video', mime: item.mime, extension: item.extension, size: item.size })
  }
  return { format: formatVersion, sourceUrl: row.sourceUrl, media }
}

export type CreatorSpaceMediaFormat = 'single_photo' | 'reel' | 'carousel'
export function creatorSpaceMediaFormat(media: CreatorSpaceMediaItem[]): CreatorSpaceMediaFormat | null {
  if (media.length === 0) return null
  if (media.length > 1) return 'carousel'
  return media[0].kind === 'video' ? 'reel' : 'single_photo'
}

export function creatorSpaceMediaLinks(media: CreatorSpaceMediaItem[]): string[] {
  return media.map(item => `https://drive.google.com/file/d/${item.sourceFileId}/view`)
}


export function displayCreatorSpaceCode(code: string): string { return code.replace(/^FR-(\d+)(-\d+)?$/, 'CR-$1$2') }
export function formatCreatorCode(number: number): string { return `CR-${String(number).padStart(3, '0')}` }
export function formatSubmissionCode(creatorNumber: number, submissionNumber: number): string { return `${formatCreatorCode(creatorNumber)}-${String(submissionNumber).padStart(4, '0')}` }

export function discussionClock(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
}
export function discussionDate(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(iso))
}

export function formatDiscussionTime(iso: string): string {
  const date = new Date(iso)
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short' }).format(date)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
  return `${day}, ${time}`
}

export interface DiscussionStrokePoint {
  x: number
  y: number
}

export interface DiscussionStroke {
  id: string
  color: string
  width?: number
  points: DiscussionStrokePoint[]
}

export interface DiscussionTextAnnotation {
  id: string
  x: number
  y: number
  text: string
  color: string
  bold: boolean
  transparentBg: boolean
}

export const SAFE_DISCUSSION_MEDIA_KEY = /^discussion\/media\/[A-Za-z0-9_-]{12,64}\.(jpg|png|webp|mp4|mov|webm)$/

export function safeDiscussionMediaKey(key: unknown): key is string {
  return typeof key === 'string' && SAFE_DISCUSSION_MEDIA_KEY.test(key)
}

export function discussionMediaKindFromKey(key: string): 'photo' | 'video' | null {
  if (!safeDiscussionMediaKey(key)) return null
  return /\.(jpg|png|webp)$/.test(key) ? 'photo' : 'video'
}

export interface DiscussionFrameAttachment {
  format: 'creator-space-attachment-v1'
  revisionSequence: number
  slideIndex?: number
  timestampLabel?: string
  mediaKind?: 'photo' | 'video' | 'drive'
  mediaUrl?: string
  sourceUrl?: string
  brand?: string
  /** Request/DB-only: staged object key for gallery uploads; stripped from public DTOs. */
  uploadedMediaKey?: string
  /** Distinguishes a gallery upload from an annotated stage frame capture. */
  attachmentOrigin?: 'frame' | 'gallery'
  strokes: DiscussionStroke[]
  texts: DiscussionTextAnnotation[]
  /** Response-only: authorized route to the stored base-frame snapshot (never parsed from clients). */
  snapshotUrl?: string
}

export function isGalleryDiscussionAttachment(
  attachment: Pick<DiscussionFrameAttachment, 'attachmentOrigin' | 'uploadedMediaKey' | 'mediaUrl'> | null | undefined,
): boolean {
  if (!attachment) return false
  return (
    attachment.attachmentOrigin === 'gallery' ||
    Boolean(attachment.uploadedMediaKey) ||
    Boolean(attachment.mediaUrl?.endsWith('/media'))
  )
}

export function discussionAttachmentShortLabel(
  attachment: Pick<DiscussionFrameAttachment, 'attachmentOrigin' | 'uploadedMediaKey' | 'mediaUrl' | 'mediaKind'> | null | undefined,
): string {
  if (!attachment) return ''
  if (isGalleryDiscussionAttachment(attachment)) {
    return attachment.mediaKind === 'video' ? 'Lampiran video' : 'Lampiran foto'
  }
  return 'Lampiran frame'
}

export function parseDiscussionFrameAttachment(value: unknown): DiscussionFrameAttachment | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  if (raw.format !== 'creator-space-attachment-v1') return null
  if (typeof raw.revisionSequence !== 'number' || !Number.isInteger(raw.revisionSequence) || raw.revisionSequence < 1 || raw.revisionSequence > 9999) return null
  if (raw.slideIndex !== undefined && (typeof raw.slideIndex !== 'number' || !Number.isInteger(raw.slideIndex) || raw.slideIndex < 0 || raw.slideIndex > 50)) return null
  if (raw.timestampLabel !== undefined && (typeof raw.timestampLabel !== 'string' || raw.timestampLabel.length > 40)) return null
  if (raw.mediaKind !== undefined && raw.mediaKind !== 'photo' && raw.mediaKind !== 'video' && raw.mediaKind !== 'drive') return null
  if (raw.attachmentOrigin !== undefined && raw.attachmentOrigin !== 'frame' && raw.attachmentOrigin !== 'gallery') return null

  let uploadedMediaKey: string | undefined
  let normalizedMediaKind: 'photo' | 'video' | 'drive' | undefined = raw.mediaKind
  let normalizedOrigin: 'frame' | 'gallery' | undefined = raw.attachmentOrigin

  if (raw.uploadedMediaKey !== undefined) {
    if (!safeDiscussionMediaKey(raw.uploadedMediaKey)) return null
    const keyKind = discussionMediaKindFromKey(raw.uploadedMediaKey)
    if (!keyKind) return null
    if (raw.mediaKind !== undefined && raw.mediaKind !== keyKind) return null
    if (raw.attachmentOrigin === 'frame') return null
    if (raw.mediaUrl !== undefined || raw.sourceUrl !== undefined) return null
    uploadedMediaKey = raw.uploadedMediaKey
    normalizedMediaKind = keyKind
    normalizedOrigin = 'gallery'
  }

  if (raw.mediaUrl !== undefined) {
    if (typeof raw.mediaUrl !== 'string' || raw.mediaUrl.length > 2048) return null
    const safeRelative = raw.mediaUrl.startsWith('/api/creator-space/')
    const safeDrive = raw.mediaUrl.startsWith('https://drive.google.com/')
    if (!safeRelative && !safeDrive) return null
  }
  if (raw.sourceUrl !== undefined) {
    if (typeof raw.sourceUrl !== 'string' || raw.sourceUrl.length > 2048 || !raw.sourceUrl.startsWith('https://drive.google.com/')) return null
  }
  if (raw.brand !== undefined && (typeof raw.brand !== 'string' || raw.brand.length > 120)) return null
  if (!Array.isArray(raw.strokes) || raw.strokes.length > 80 || !Array.isArray(raw.texts) || raw.texts.length > 40) return null

  const hexColor = /^#[0-9a-fA-F]{3,8}$/
  const strokes: DiscussionStroke[] = []
  for (const entry of raw.strokes) {
    if (!entry || typeof entry !== 'object') return null
    const s = entry as Record<string, unknown>
    if (typeof s.id !== 'string' || !s.id || s.id.length > 80 || typeof s.color !== 'string' || !hexColor.test(s.color)) return null
    if (s.width !== undefined && (typeof s.width !== 'number' || !Number.isFinite(s.width) || s.width < 0.2 || s.width > 12)) return null
    if (!Array.isArray(s.points) || s.points.length < 1 || s.points.length > 800) return null
    const points: DiscussionStrokePoint[] = []
    for (const pt of s.points) {
      if (!pt || typeof pt !== 'object') return null
      const p = pt as Record<string, unknown>
      if (typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < -5 || p.x > 105 || p.y < -5 || p.y > 185) return null
      points.push({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 })
    }
    strokes.push({ id: s.id, color: s.color, ...(s.width !== undefined ? { width: s.width } : {}), points })
  }

  const texts: DiscussionTextAnnotation[] = []
  for (const entry of raw.texts) {
    if (!entry || typeof entry !== 'object') return null
    const t = entry as Record<string, unknown>
    if (typeof t.id !== 'string' || !t.id || t.id.length > 80 || typeof t.text !== 'string' || !t.text.trim() || t.text.length > 200) return null
    if (typeof t.color !== 'string' || !hexColor.test(t.color) || typeof t.bold !== 'boolean' || typeof t.transparentBg !== 'boolean') return null
    if (typeof t.x !== 'number' || typeof t.y !== 'number' || !Number.isFinite(t.x) || !Number.isFinite(t.y) || t.x < -5 || t.x > 105 || t.y < -5 || t.y > 185) return null
    texts.push({ id: t.id, x: Math.round(t.x * 100) / 100, y: Math.round(t.y * 100) / 100, text: t.text.trim(), color: t.color, bold: t.bold, transparentBg: t.transparentBg })
  }

  return {
    format: 'creator-space-attachment-v1',
    revisionSequence: raw.revisionSequence,
    ...(raw.slideIndex !== undefined ? { slideIndex: raw.slideIndex } : {}),
    ...(raw.timestampLabel !== undefined ? { timestampLabel: raw.timestampLabel } : {}),
    ...(normalizedMediaKind !== undefined ? { mediaKind: normalizedMediaKind } : {}),
    ...(raw.mediaUrl !== undefined ? { mediaUrl: raw.mediaUrl } : {}),
    ...(raw.sourceUrl !== undefined ? { sourceUrl: raw.sourceUrl } : {}),
    ...(raw.brand !== undefined ? { brand: raw.brand } : {}),
    ...(uploadedMediaKey !== undefined ? { uploadedMediaKey } : {}),
    ...(normalizedOrigin !== undefined ? { attachmentOrigin: normalizedOrigin } : {}),
    strokes,
    texts,
  }
}

export interface DiscussionFollower { kind: 'staff' | 'creator'; id: string; name: string }
export interface DiscussionUnreadAuthor extends DiscussionFollower { count: number; firstUnreadRevisionId: string }
export interface DiscussionNotification { messageId: string; submissionId: string; revisionId: string; sequence: number; submissionCode: string; authorName: string; body: string; createdAt: string }
export interface DiscussionReply { id: string; body: string; authorName: string }
export type DiscussionStatusEvent = { status: 'need_review'; kind: 'submitted' | 'revised' } | { status: 'approved' | 'rejected'; reason: string | null }
export interface DiscussionMessage { statusEvent?: DiscussionStatusEvent | null; attachment?: DiscussionFrameAttachment | null; ordinal?: number; reviewEventId: string | null; isOwn: boolean; replyTo: DiscussionReply | null; id: string; body: string; authorName: string; authorKind: string; createdAt: string; sourceRevisionId: string; sequence: number }
/**
 * Public Drive thumbnail for a file shared via link. A cross-origin Drive
 * iframe cannot be read as pixels, so this is the base image for frame
 * attachments of Drive-backed media (video poster frame or the photo itself).
 */
export function driveThumbnailUrl(fileId: string, width = 1000): string {
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w${width}`
}

export function drivePreviewUrl(value: string): string { return canonicalDriveFileUrl(value).replace(/\/view$/, '/preview') }

export const CREATOR_SPACE_STATUS_LABELS = { need_review: 'Review', approved: 'Approve', rejected: 'Revise' } as const
export type CreatorSpaceStatus = keyof typeof CREATOR_SPACE_STATUS_LABELS
export function creatorSpacePaymentLabel(row: { status: string; paidAt: string | null }): 'Ready To Pay' | 'Paid' | null {
  if (row.status !== 'approved') return null
  return row.paidAt ? 'Paid' : 'Ready To Pay'
}
export interface CreatorSpaceSubmissionView { followers?: DiscussionFollower[]; unreadDiscussionAuthors?: DiscussionUnreadAuthor[]; unreadDiscussionCount?: number; firstUnreadRevisionId?: string | null; paidAt: string | null; paidByName: string | null; id: string; submissionCode: string; creatorProfileId: string; creatorName: string; creatorId: string; title: string; brand: string; completedOn: string | null; status: CreatorSpaceStatus; revision: number; latestSequence: number; driveUrl: string; mediaLinks?: string[]; mediaFormat?: CreatorSpaceMediaFormat; linkedContentId: string | null; createdAt: string; updatedAt: string }
export function canonicalDriveFileUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('Link file Drive tidak valid')
  let url: URL
  const trimmed = value.trim()
  const normalized = /^drive\.google\.com\//i.test(trimmed) ? `https://${trimmed}` : trimmed
  try { url = new URL(normalized) } catch { throw new Error('Gunakan link HTTPS file Google Drive') }
  if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com' || url.port || url.username || url.password) throw new Error('Gunakan link file Google Drive publik')
  const id = /^\/file\/d\/([A-Za-z0-9_-]+)(?:\/|$)/.exec(url.pathname)?.[1] ?? (['/uc', '/open'].includes(url.pathname) ? url.searchParams.get('id') : null)
  if (!id || !/^[A-Za-z0-9_-]{8,200}$/.test(id)) throw new Error('Gunakan link langsung ke satu file, bukan folder')
  return `https://drive.google.com/file/d/${id}/view`
}
