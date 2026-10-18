import 'server-only'
import { and, desc, eq, inArray, lt, or, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { creators, freelanceDiscussionMessages, freelanceSubmissionRevisions, freelanceSubmissions, freelancerProfiles, teamMembers } from '@/db/schema'

export type DiscussionAuthor = { kind: 'staff' | 'freelancer'; id: string; name: string }
export async function postDiscussionMessage(db: DbConnection, submissionId: string, input: { revisionId: string; body: string; requestId: string; replyToMessageId?: string | null }, author: DiscussionAuthor) {
  const body = input.body.trim()
  const replyToMessageId = input.replyToMessageId ?? null
  if (!body || body.length > 2000 || !/^[A-Za-z0-9_-]{8,100}$/.test(input.requestId)) throw new Error('Pesan wajib diisi maksimal 2000 karakter')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${submissionId}`}))`)
    const [submission] = await tx.select().from(freelanceSubmissions).where(and(eq(freelanceSubmissions.id, submissionId), ...(author.kind === 'freelancer' ? [eq(freelanceSubmissions.freelancerProfileId, author.id)] : []))).limit(1)
    if (!submission) throw new Error('Kiriman tidak ditemukan')
    let name = author.name
    if (author.kind === 'freelancer') {
      const [row] = await tx.select({ profile: freelancerProfiles, creator: creators }).from(freelancerProfiles).innerJoin(creators, eq(creators.id, freelancerProfiles.creatorId)).where(eq(freelancerProfiles.id, author.id)).limit(1)
      if (!row || row.profile.archivedAt || row.creator.archivedAt || row.creator.employmentStatus !== 'freelance') throw new Error('Freelancer tidak aktif')
      name = row.creator.name
    } else {
      const [staff] = await tx.select().from(teamMembers).where(eq(teamMembers.id, author.id)).limit(1)
      if (!staff || staff.status !== 'active' || !['admin', 'editor'].includes(staff.role)) throw new Error('Reviewer tidak aktif')
      name = staff.name
    }
    const [revision] = await tx.select().from(freelanceSubmissionRevisions).where(and(eq(freelanceSubmissionRevisions.id, input.revisionId), eq(freelanceSubmissionRevisions.submissionId, submissionId))).limit(1)
    if (!revision) throw new Error('Versi kiriman sudah berubah atau tidak cocok')
    if (replyToMessageId) {
      const [parent] = await tx.select({ id: freelanceDiscussionMessages.id }).from(freelanceDiscussionMessages).where(and(eq(freelanceDiscussionMessages.id, replyToMessageId), eq(freelanceDiscussionMessages.submissionId, submissionId), eq(freelanceDiscussionMessages.sourceRevisionId, revision.id))).limit(1)
      if (!parent) throw new Error('Pesan balasan tidak ditemukan di versi ini')
    }
    const authorKey = `${author.kind}:${author.id}`
    const [previous] = await tx.select().from(freelanceDiscussionMessages).where(and(eq(freelanceDiscussionMessages.submissionId, submissionId), eq(freelanceDiscussionMessages.authorKey, authorKey), eq(freelanceDiscussionMessages.requestId, input.requestId))).limit(1)
    if (previous) { if (previous.body !== body || previous.sourceRevisionId !== revision.id || previous.replyToMessageId !== replyToMessageId) throw new Error('Request pesan sudah dipakai'); return { id: previous.id } }
    const id = nanoid()
    await tx.insert(freelanceDiscussionMessages).values({ id, submissionId, sourceRevisionId: revision.id, authorKind: author.kind, staffId: author.kind === 'staff' ? author.id : null, freelancerId: author.kind === 'freelancer' ? author.id : null, authorKey, authorName: name, requestId: input.requestId, body, replyToMessageId })
    return { id }
  })
}
export async function listDiscussionMessages(db: DbConnection, submissionId: string, input: { ownerId?: string; cursor?: string; revisionId?: string; viewer?: { kind: DiscussionAuthor['kind']; id: string } } = {}) {
  const [submission] = await db.select({ id: freelanceSubmissions.id }).from(freelanceSubmissions).where(and(eq(freelanceSubmissions.id, submissionId), ...(input.ownerId ? [eq(freelanceSubmissions.freelancerProfileId, input.ownerId)] : []))).limit(1)
  if (!submission) throw new Error('Kiriman tidak ditemukan')
  if (input.revisionId !== undefined) {
    const [revision] = await db.select({ id: freelanceSubmissionRevisions.id }).from(freelanceSubmissionRevisions).where(and(eq(freelanceSubmissionRevisions.id, input.revisionId), eq(freelanceSubmissionRevisions.submissionId, submissionId))).limit(1)
    if (!revision) throw new Error('Versi kiriman tidak ditemukan')
  }
  let before: { at: string; id: string } | undefined
  if (input.cursor) { const parsed = JSON.parse(Buffer.from(input.cursor, 'base64url').toString()) as { at?: unknown; id?: unknown }; if (typeof parsed.at !== 'string' || typeof parsed.id !== 'string') throw new Error('Cursor tidak valid'); before = { at: parsed.at, id: parsed.id } }
  const rows = await db.select({ id: freelanceDiscussionMessages.id, authorKey: freelanceDiscussionMessages.authorKey, reviewEventId: freelanceDiscussionMessages.reviewEventId, replyToMessageId: freelanceDiscussionMessages.replyToMessageId, body: freelanceDiscussionMessages.body, authorName: freelanceDiscussionMessages.authorName, authorKind: freelanceDiscussionMessages.authorKind, createdAt: freelanceDiscussionMessages.createdAt, sourceRevisionId: freelanceDiscussionMessages.sourceRevisionId, sequence: freelanceSubmissionRevisions.sequence }).from(freelanceDiscussionMessages).innerJoin(freelanceSubmissionRevisions, eq(freelanceSubmissionRevisions.id, freelanceDiscussionMessages.sourceRevisionId)).where(and(eq(freelanceDiscussionMessages.submissionId, submissionId), ...(input.revisionId !== undefined ? [eq(freelanceDiscussionMessages.sourceRevisionId, input.revisionId)] : []), ...(before ? [or(lt(freelanceDiscussionMessages.createdAt, before.at), and(eq(freelanceDiscussionMessages.createdAt, before.at), lt(freelanceDiscussionMessages.id, before.id)))] : []))).orderBy(desc(freelanceDiscussionMessages.createdAt), desc(freelanceDiscussionMessages.id)).limit(51)
  const page = rows.slice(0, 50), oldest = page.at(-1)
  const parentIds = [...new Set(page.flatMap((row) => row.replyToMessageId ? [row.replyToMessageId] : []))]
  const parents = parentIds.length ? await db.select({ id: freelanceDiscussionMessages.id, authorName: freelanceDiscussionMessages.authorName, body: freelanceDiscussionMessages.body, revisionId: freelanceDiscussionMessages.sourceRevisionId }).from(freelanceDiscussionMessages).where(and(eq(freelanceDiscussionMessages.submissionId, submissionId), inArray(freelanceDiscussionMessages.id, parentIds))) : []
  const byId = new Map(parents.map((parent) => [parent.id, parent]))
  const messages = page.reverse().map(({ replyToMessageId, authorKey, ...row }) => {
    const parent = replyToMessageId ? byId.get(replyToMessageId) : undefined
    return { ...row, isOwn: !!input.viewer && authorKey === `${input.viewer.kind}:${input.viewer.id}`, replyTo: parent?.revisionId === row.sourceRevisionId ? { id: parent.id, body: parent.body, authorName: parent.authorName } : null }
  })
  return { messages, nextCursor: rows.length > 50 && oldest ? Buffer.from(JSON.stringify({ at: oldest.createdAt, id: oldest.id })).toString('base64url') : null }
}
