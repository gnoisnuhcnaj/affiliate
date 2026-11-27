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

export interface DiscussionFollower { kind: 'staff' | 'creator'; id: string; name: string }
export interface DiscussionUnreadAuthor extends DiscussionFollower { count: number; firstUnreadRevisionId: string }
export interface DiscussionNotification { messageId: string; submissionId: string; revisionId: string; sequence: number; submissionCode: string; authorName: string; body: string; createdAt: string }
export interface DiscussionReply { id: string; body: string; authorName: string }
export type DiscussionStatusEvent = { status: 'need_review'; kind: 'submitted' | 'revised' } | { status: 'approved' | 'rejected'; reason: string | null }
export interface DiscussionMessage { statusEvent?: DiscussionStatusEvent | null; ordinal?: number; reviewEventId: string | null; isOwn: boolean; replyTo: DiscussionReply | null; id: string; body: string; authorName: string; authorKind: string; createdAt: string; sourceRevisionId: string; sequence: number }
export function drivePreviewUrl(value: string): string { return canonicalDriveFileUrl(value).replace(/\/view$/, '/preview') }

export const CREATOR_SPACE_STATUS_LABELS = { need_review: 'Review', approved: 'Approve', rejected: 'Revise' } as const
export type CreatorSpaceStatus = keyof typeof CREATOR_SPACE_STATUS_LABELS
export function creatorSpacePaymentLabel(row: { status: string; paidAt: string | null }): 'Ready To Pay' | 'PAID' | null {
  if (row.status !== 'approved') return null
  return row.paidAt ? 'PAID' : 'Ready To Pay'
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
