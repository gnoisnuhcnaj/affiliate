export function formatCreatorCode(number: number): string { return `FR-${String(number).padStart(3, '0')}` }
export function formatSubmissionCode(freelancerNumber: number, submissionNumber: number): string { return `${formatCreatorCode(freelancerNumber)}-${String(submissionNumber).padStart(4, '0')}` }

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

export interface DiscussionFollower { kind: 'staff' | 'creator' | 'freelancer'; id: string; name: string }
export interface DiscussionUnreadAuthor extends DiscussionFollower { count: number; firstUnreadRevisionId: string }
export interface DiscussionNotification { messageId: string; submissionId: string; revisionId: string; sequence: number; submissionCode: string; authorName: string; body: string; createdAt: string }
export interface DiscussionReply { id: string; body: string; authorName: string }
export type DiscussionStatusEvent = { status: 'need_review'; kind: 'submitted' | 'revised' } | { status: 'approved' | 'rejected'; reason: string | null }
export interface DiscussionMessage { statusEvent?: DiscussionStatusEvent | null; ordinal?: number; reviewEventId: string | null; isOwn: boolean; replyTo: DiscussionReply | null; id: string; body: string; authorName: string; authorKind: string; createdAt: string; sourceRevisionId: string; sequence: number }
export function drivePreviewUrl(value: string): string { return canonicalDriveFileUrl(value).replace(/\/view$/, '/preview') }

export const CREATOR_SPACE_STATUS_LABELS = { need_review: 'Need Review', approved: 'Approve', rejected: 'Reject' } as const
export type CreatorSpaceStatus = keyof typeof CREATOR_SPACE_STATUS_LABELS
export function creatorSpacePaymentLabel(row: { status: string; paidAt: string | null }): 'Ready To Pay' | 'PAID' | null {
  if (row.status !== 'approved') return null
  return row.paidAt ? 'PAID' : 'Ready To Pay'
}
export type CreatorSpaceSubmissionView = Omit<LegacyCreatorSpaceSubmissionView, 'freelancerProfileId' | 'freelancerName'> & { creatorProfileId: string; creatorName: string }
/** Response shape retained exclusively for pre-Creator-Space API consumers. */
export interface LegacyCreatorSpaceSubmissionView { followers?: DiscussionFollower[]; unreadDiscussionAuthors?: DiscussionUnreadAuthor[]; unreadDiscussionCount?: number; firstUnreadRevisionId?: string | null; paidAt: string | null; paidByName: string | null; id: string; submissionCode: string; freelancerProfileId: string; freelancerName: string; creatorId: string; title: string; brand: string; completedOn: string | null; status: CreatorSpaceStatus; revision: number; latestSequence: number; driveUrl: string; linkedContentId: string | null; createdAt: string; updatedAt: string }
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
