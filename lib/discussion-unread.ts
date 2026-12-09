import 'server-only'
import { canonicalDiscussionKind, discussionPrincipalKey } from './creator-space-storage'
import { and, asc, eq, gt, inArray, ne, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { memberToView } from './api-team'
import { hasPagePermission } from './pages'
import type { DiscussionUnreadAuthor } from './creator-space-types'
import { appSettings, creators, creatorSpaceDiscussionFollowers as followers, creatorSpaceDiscussionMessages as messages, creatorSpaceDiscussionReads as reads, creatorSpaceSubmissionRevisions as revisions, creatorSpaceSubmissions as submissions, creatorPortalProfiles, teamMembers } from '@/db/schema'

export interface DiscussionViewer { kind: 'staff' | 'creator'; id: string }
export interface UnreadDiscussion { unreadDiscussionCount: number; firstUnreadRevisionId: string | null; unreadDiscussionAuthors: DiscussionUnreadAuthor[] }

async function baseline(db: DbConnection) {
  const [setting] = await db.select().from(appSettings).where(eq(appSettings.key, 'discussion_unread_baseline'))
  if (!setting || !/^\d+$/.test(setting.value)) throw new Error('Indikator diskusi belum dikonfigurasi')
  const value = Number(setting.value)
  if (!Number.isSafeInteger(value)) throw new Error('Indikator diskusi belum dikonfigurasi')
  return value
}

export async function unreadDiscussionCounts(db: DbConnection, submissionIds: string[], viewer: DiscussionViewer): Promise<Map<string, UnreadDiscussion>> {
  const result = new Map<string, UnreadDiscussion>()
  if (!submissionIds.length) return result
  const start = await baseline(db), key = discussionPrincipalKey(viewer.kind, viewer.id)
  const lastStaff = db
    .select({
      submissionId: messages.submissionId,
      maxOrdinal: sql<number>`max(${messages.ordinal})`.as('max_staff_ordinal'),
    })
    .from(messages)
    .where(and(inArray(messages.submissionId, submissionIds), eq(messages.authorKind, 'staff')))
    .groupBy(messages.submissionId)
    .as('last_staff')

  const baseQuery = db
    .select({
      submissionId: messages.submissionId,
      revisionId: messages.sourceRevisionId,
      authorKind: messages.authorKind,
      staffId: messages.staffId,
      creatorProfileId: messages.creatorProfileId,
      authorName: messages.authorName,
      count: sql<number>`count(*)::integer`,
      firstOrdinal: sql<number>`min(${messages.ordinal})`,
    })
    .from(messages)
    .innerJoin(submissions, eq(submissions.id, messages.submissionId))
    .leftJoin(reads, and(eq(reads.revisionId, messages.sourceRevisionId), eq(reads.viewerKey, key)))

  const rows = viewer.kind === 'staff'
    ? await baseQuery
        .leftJoin(followers, and(eq(followers.submissionId, messages.submissionId), eq(followers.staffId, viewer.id)))
        .leftJoin(lastStaff, eq(lastStaff.submissionId, messages.submissionId))
        .where(and(
          inArray(messages.submissionId, submissionIds),
          ne(messages.authorKey, key),
          gt(messages.ordinal, start),
          sql`${messages.ordinal} > coalesce(${reads.lastReadOrdinal}, 0)`,
          sql`(
            (${followers.staffId} is not null and ${messages.ordinal} > ${followers.afterOrdinal})
            or (
              ${followers.staffId} is null
              and ${messages.authorKind} = 'freelancer'
              and ${messages.ordinal} > coalesce(${lastStaff.maxOrdinal}, 0)
            )
          )`,
        ))
        .groupBy(messages.submissionId, messages.sourceRevisionId, messages.authorKind, messages.staffId, messages.creatorProfileId, messages.authorName)
        .orderBy(asc(sql`min(${messages.ordinal})`))
    : await baseQuery
        .where(and(
          inArray(messages.submissionId, submissionIds),
          ne(messages.authorKey, key),
          gt(messages.ordinal, start),
          sql`${messages.ordinal} > coalesce(${reads.lastReadOrdinal}, 0)`,
          eq(submissions.creatorProfileId, viewer.id),
        ))
        .groupBy(messages.submissionId, messages.sourceRevisionId, messages.authorKind, messages.staffId, messages.creatorProfileId, messages.authorName)
        .orderBy(asc(sql`min(${messages.ordinal})`))
  for (const row of rows) {
    const current = result.get(row.submissionId) ?? { unreadDiscussionCount: 0, firstUnreadRevisionId: row.revisionId, unreadDiscussionAuthors: [] }
    const kind = canonicalDiscussionKind(row.authorKind)
    const id = kind === 'staff' ? row.staffId : row.creatorProfileId
    if (id) {
      const author = current.unreadDiscussionAuthors.find(person => person.kind === kind && person.id === id)
      if (author) author.count += row.count
      else current.unreadDiscussionAuthors.push({ kind, id, name: row.authorName, count: row.count, firstUnreadRevisionId: row.revisionId })
    }
    current.unreadDiscussionCount += row.count
    result.set(row.submissionId, current)
  }
  return result
}

export async function markDiscussionRead(db: DbConnection, submissionId: string, revisionId: string, throughMessageId: string, viewer: DiscussionViewer) {
  const key = discussionPrincipalKey(viewer.kind, viewer.id)
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${submissionId}`}))`)
    const [submission] = await tx.select().from(submissions).where(and(eq(submissions.id, submissionId), ...(viewer.kind === 'creator' ? [eq(submissions.creatorProfileId, viewer.id)] : [])))
    if (!submission) throw new Error('Diskusi tidak tersedia')
    if (viewer.kind === 'staff') {
      const [staff] = await tx.select().from(teamMembers).where(and(eq(teamMembers.id, viewer.id), eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active')))
      if (!staff || !hasPagePermission(memberToView(staff), '/creator-space', 'view')) throw new Error('Akses ditolak')
    } else {
      const [profile] = await tx.select({ profile: creatorPortalProfiles, creator: creators }).from(creatorPortalProfiles).innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(eq(creatorPortalProfiles.id, viewer.id))
      if (!profile || profile.profile.archivedAt || profile.creator.archivedAt || profile.creator.employmentStatus !== 'freelance') throw new Error('Akses ditolak')
    }
    const [message] = await tx.select({ ordinal: messages.ordinal }).from(messages).innerJoin(revisions, eq(revisions.id, messages.sourceRevisionId)).where(and(eq(messages.id, throughMessageId), eq(messages.submissionId, submissionId), eq(messages.sourceRevisionId, revisionId), eq(revisions.submissionId, submissionId)))
    if (!message) throw new Error('Pesan/versi tidak cocok')
    const changed = await tx.insert(reads).values({ revisionId, viewerKey: key, lastReadOrdinal: message.ordinal }).onConflictDoUpdate({ target: [reads.revisionId, reads.viewerKey], set: { lastReadOrdinal: message.ordinal, updatedAt: new Date().toISOString() }, setWhere: sql`${reads.lastReadOrdinal} < ${message.ordinal}` }).returning()
    // Only invalidate snapshots; receipt identity and watermark remain private.
    if (changed.length) await tx.execute(sql`select pg_notify('creator_space_changes', ${JSON.stringify({ submissionId, ownerId: submission.creatorProfileId })})`)
    return { ok: true, advanced: changed.length > 0 }
  })
}
