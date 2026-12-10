import 'server-only'
import { canonicalDiscussionKind, discussionPrincipalKey, storedDiscussionKind } from './creator-space-storage'
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { ensureStaffFollower } from './discussion-followers'
import type { DbConnection } from '@/db'
import { memberToView } from './api-team'
import { hasPagePermission } from './pages'
import { discussionAttachmentShortLabel, parseDiscussionFrameAttachment, type DiscussionFrameAttachment, type DiscussionStatusEvent } from './creator-space-types'
import { storedFrameSnapshotKey, withFrameSnapshotKey } from './discussion-frame-snapshot'
import { claimDiscussionUploadedMedia, toPublicDiscussionAttachment } from './discussion-media-upload'
import { creators, creatorSpaceReviewEvents, creatorSpaceDiscussionMessages, creatorSpaceSubmissionRevisions, creatorSpaceSubmissions, creatorPortalProfiles, teamMembers } from '@/db/schema'

export type DiscussionAuthor = { kind: 'staff' | 'creator'; id: string; name: string }
export async function postDiscussionMessage(db: DbConnection, submissionId: string, input: { revisionId: string; body: string; requestId: string; replyToMessageId?: string | null; attachment?: DiscussionFrameAttachment | null; snapshotKey?: string | null }, author: DiscussionAuthor): Promise<{ id: string; storedSnapshotKey: string | null }> {
  const body = input.body.trim()
  const replyToMessageId = input.replyToMessageId ?? null
  const attachment = input.attachment === undefined || input.attachment === null ? null : parseDiscussionFrameAttachment(input.attachment)
  if (input.attachment != null && !attachment) throw new Error('Lampiran frame tidak valid')
  if ((!body && !attachment) || body.length > 2000 || !/^[A-Za-z0-9_-]{8,100}$/.test(input.requestId)) throw new Error('Pesan wajib diisi maksimal 2000 karakter')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${submissionId}`}))`)
    const [submission] = await tx.select().from(creatorSpaceSubmissions).where(and(eq(creatorSpaceSubmissions.id, submissionId), ...(author.kind === 'creator' ? [eq(creatorSpaceSubmissions.creatorProfileId, author.id)] : []))).limit(1)
    if (!submission) throw new Error('Kiriman tidak ditemukan')
    let name = author.name
    if (author.kind === 'creator') {
      const [row] = await tx.select({ profile: creatorPortalProfiles, creator: creators }).from(creatorPortalProfiles).innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(eq(creatorPortalProfiles.id, author.id)).limit(1)
      if (!row || row.profile.archivedAt || row.creator.archivedAt || row.creator.employmentStatus !== 'freelance') throw new Error('Freelancer tidak aktif')
      name = row.creator.name
    } else {
      const [staff] = await tx.select().from(teamMembers).where(eq(teamMembers.id, author.id)).limit(1)
      if (!staff || staff.type !== 'human' || staff.status !== 'active' || !hasPagePermission(memberToView(staff), '/creator-space', 'edit')) throw new Error('Reviewer tidak aktif')
      name = staff.name
    }
    const [revision] = await tx.select().from(creatorSpaceSubmissionRevisions).where(and(eq(creatorSpaceSubmissionRevisions.id, input.revisionId), eq(creatorSpaceSubmissionRevisions.submissionId, submissionId))).limit(1)
    if (!revision) throw new Error('Versi kiriman sudah berubah atau tidak cocok')
    if (replyToMessageId) {
      const [parent] = await tx.select({ id: creatorSpaceDiscussionMessages.id, submissionEvent: creatorSpaceDiscussionMessages.submissionEvent, reviewEventId: creatorSpaceDiscussionMessages.reviewEventId }).from(creatorSpaceDiscussionMessages).where(and(eq(creatorSpaceDiscussionMessages.id, replyToMessageId), eq(creatorSpaceDiscussionMessages.submissionId, submissionId), eq(creatorSpaceDiscussionMessages.sourceRevisionId, revision.id))).limit(1)
      if (!parent || parent.submissionEvent || parent.reviewEventId) throw new Error('Pesan balasan tidak ditemukan di versi ini')
    }
    const authorKey = discussionPrincipalKey(author.kind, author.id)
    const [previous] = await tx.select().from(creatorSpaceDiscussionMessages).where(and(eq(creatorSpaceDiscussionMessages.submissionId, submissionId), eq(creatorSpaceDiscussionMessages.authorKey, authorKey), eq(creatorSpaceDiscussionMessages.requestId, input.requestId))).limit(1)
    if (previous) { if (previous.body !== body || previous.sourceRevisionId !== revision.id || previous.replyToMessageId !== replyToMessageId || JSON.stringify(parseDiscussionFrameAttachment(previous.attachment)) !== JSON.stringify(attachment)) throw new Error('Request pesan sudah dipakai'); return { id: previous.id, storedSnapshotKey: storedFrameSnapshotKey(previous.attachment) } }
    if (author.kind === 'staff') await ensureStaffFollower(tx, submissionId, author.id)
    const id = nanoid()
    await claimDiscussionUploadedMedia(tx, { attachment, submissionId, authorKey, operationId: id })
    const storedAttachment = withFrameSnapshotKey(attachment, input.snapshotKey)
    await tx.insert(creatorSpaceDiscussionMessages).values({ id, submissionId, sourceRevisionId: revision.id, authorKind: storedDiscussionKind(author.kind), staffId: author.kind === 'staff' ? author.id : null, creatorProfileId: author.kind === 'creator' ? author.id : null, authorKey, authorName: name, requestId: input.requestId, body, replyToMessageId, attachment: storedAttachment })
    return { id, storedSnapshotKey: storedFrameSnapshotKey(storedAttachment) }
  })
}
export async function listDiscussionMessages(db: DbConnection, submissionId: string, input: { ownerId?: string; cursor?: string; revisionId?: string; viewer?: { kind: DiscussionAuthor['kind']; id: string } } = {}) {
  const [submission] = await db.select({ id: creatorSpaceSubmissions.id }).from(creatorSpaceSubmissions).where(and(eq(creatorSpaceSubmissions.id, submissionId), ...(input.ownerId ? [eq(creatorSpaceSubmissions.creatorProfileId, input.ownerId)] : []))).limit(1)
  if (!submission) throw new Error('Kiriman tidak ditemukan')
  if (input.revisionId !== undefined) {
    const [revision] = await db.select({ id: creatorSpaceSubmissionRevisions.id }).from(creatorSpaceSubmissionRevisions).where(and(eq(creatorSpaceSubmissionRevisions.id, input.revisionId), eq(creatorSpaceSubmissionRevisions.submissionId, submissionId))).limit(1)
    if (!revision) throw new Error('Versi kiriman tidak ditemukan')
  }
  let before: number | undefined
  if (input.cursor) { const parsed: unknown = JSON.parse(Buffer.from(input.cursor, 'base64url').toString()); if (!parsed || typeof parsed !== 'object' || !('ordinal' in parsed) || typeof parsed.ordinal !== 'number' || !Number.isSafeInteger(parsed.ordinal) || parsed.ordinal < 1) throw new Error('Cursor tidak valid'); before = parsed.ordinal }
  const rows = await db.select({ submissionEvent: creatorSpaceDiscussionMessages.submissionEvent, decision: creatorSpaceReviewEvents.decision, reason: creatorSpaceReviewEvents.reason, ordinal: creatorSpaceDiscussionMessages.ordinal, id: creatorSpaceDiscussionMessages.id, authorKey: creatorSpaceDiscussionMessages.authorKey, reviewEventId: creatorSpaceDiscussionMessages.reviewEventId, replyToMessageId: creatorSpaceDiscussionMessages.replyToMessageId, body: creatorSpaceDiscussionMessages.body, attachment: creatorSpaceDiscussionMessages.attachment, authorName: creatorSpaceDiscussionMessages.authorName, authorKind: creatorSpaceDiscussionMessages.authorKind, createdAt: creatorSpaceDiscussionMessages.createdAt, sourceRevisionId: creatorSpaceDiscussionMessages.sourceRevisionId, sequence: creatorSpaceSubmissionRevisions.sequence }).from(creatorSpaceDiscussionMessages).innerJoin(creatorSpaceSubmissionRevisions, eq(creatorSpaceSubmissionRevisions.id, creatorSpaceDiscussionMessages.sourceRevisionId)).leftJoin(creatorSpaceReviewEvents, and(eq(creatorSpaceReviewEvents.id, creatorSpaceDiscussionMessages.reviewEventId), eq(creatorSpaceReviewEvents.submissionId, creatorSpaceDiscussionMessages.submissionId), eq(creatorSpaceReviewEvents.revisionId, creatorSpaceDiscussionMessages.sourceRevisionId))).where(and(eq(creatorSpaceDiscussionMessages.submissionId, submissionId), ...(input.revisionId !== undefined ? [eq(creatorSpaceDiscussionMessages.sourceRevisionId, input.revisionId)] : []), ...(before ? [lt(creatorSpaceDiscussionMessages.ordinal, before)] : []))).orderBy(desc(creatorSpaceDiscussionMessages.ordinal)).limit(51)
  const page = rows.slice(0, 50), oldest = page.at(-1)
  const parentIds = [...new Set(page.flatMap((row) => row.replyToMessageId ? [row.replyToMessageId] : []))]
  const parents = parentIds.length ? await db.select({ id: creatorSpaceDiscussionMessages.id, authorName: creatorSpaceDiscussionMessages.authorName, body: creatorSpaceDiscussionMessages.body, attachment: creatorSpaceDiscussionMessages.attachment, revisionId: creatorSpaceDiscussionMessages.sourceRevisionId }).from(creatorSpaceDiscussionMessages).where(and(eq(creatorSpaceDiscussionMessages.submissionId, submissionId), inArray(creatorSpaceDiscussionMessages.id, parentIds))) : []
  const byId = new Map(parents.map((parent) => [parent.id, parent]))
  const messages = page.reverse().map(({ replyToMessageId, authorKey, submissionEvent, decision, reason, attachment, ...row }) => {
    const statusEvent: DiscussionStatusEvent | null = submissionEvent === 'submitted' || submissionEvent === 'revised' ? { status: 'need_review', kind: submissionEvent } : decision === 'approved' || decision === 'rejected' ? { status: decision, reason } : null
    const parent = replyToMessageId ? byId.get(replyToMessageId) : undefined
    const mode = input.ownerId ? 'creator' : 'staff'
    const publicAttachment = toPublicDiscussionAttachment(attachment, mode, submissionId, row.id)
    const parentAttachment = parent?.attachment ? parseDiscussionFrameAttachment(parent.attachment) : null
    return { ...row, attachment: publicAttachment, authorKind: canonicalDiscussionKind(row.authorKind), statusEvent, isOwn: !!input.viewer && authorKey === discussionPrincipalKey(input.viewer.kind, input.viewer.id), replyTo: parent?.revisionId === row.sourceRevisionId ? { id: parent.id, body: parent.body || discussionAttachmentShortLabel(parentAttachment) || (parent.attachment ? 'Lampiran frame' : ''), authorName: parent.authorName } : null }
  })
  return { messages, nextCursor: rows.length > 50 && oldest ? Buffer.from(JSON.stringify({ ordinal: oldest.ordinal })).toString('base64url') : null }
}
