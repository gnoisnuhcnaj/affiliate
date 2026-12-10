import 'server-only'
import { discussionPrincipalKey } from './creator-space-storage'
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { creators, creatorSpaceDiscussionFollowers as followers, creatorSpaceDiscussionMessages as messages, creatorSpaceSubmissions as submissions, creatorSpaceSubmissionRevisions as revisions, teamMembers } from '@/db/schema'
import { hasPagePermission } from './pages'
import { memberToView } from './api-team'
import { discussionAttachmentShortLabel, displayCreatorSpaceCode, parseDiscussionFrameAttachment, type DiscussionFollower, type DiscussionNotification } from './creator-space-types'
import type { DiscussionViewer } from './discussion-unread'

type Transaction = Parameters<Parameters<DbConnection['transaction']>[0]>[0]
export async function ensureStaffFollower(tx: Transaction, submissionId: string, staffId: string) {
  const [staff] = await tx.select().from(teamMembers).where(eq(teamMembers.id, staffId))
  if (!staff || staff.type !== 'human' || staff.status !== 'active' || !hasPagePermission(memberToView(staff), '/creator-space', 'view')) return
  const [last] = await tx.select({ ordinal: sql<number>`coalesce(max(${messages.ordinal}), 0)::bigint` }).from(messages).where(eq(messages.submissionId, submissionId))
  await tx.insert(followers).values({ submissionId, staffId, afterOrdinal: last.ordinal }).onConflictDoNothing()
}

export async function discussionFollowers(db: DbConnection, submissionIds: string[]): Promise<Map<string, DiscussionFollower[]>> {
  const result = new Map<string, DiscussionFollower[]>()
  if (!submissionIds.length) return result
  const owners = await db.select({ submissionId: submissions.id, id: submissions.creatorProfileId, name: creators.name }).from(submissions).innerJoin(creators, eq(creators.id, submissions.creatorId)).where(inArray(submissions.id, submissionIds))
  for (const owner of owners) result.set(owner.submissionId, [{ kind: 'creator', id: owner.id, name: owner.name }])
  const staff = await db.select({ submissionId: followers.submissionId, member: teamMembers }).from(followers).innerJoin(teamMembers, eq(teamMembers.id, followers.staffId)).where(and(inArray(followers.submissionId, submissionIds), eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active'))).orderBy(asc(teamMembers.name))
  for (const row of staff) if (hasPagePermission(memberToView(row.member), '/creator-space', 'view')) result.get(row.submissionId)?.push({ kind: 'staff', id: row.member.id, name: row.member.name })
  return result
}

/** Call only after fresh session authorization; a follower never grants page access. */
export async function discussionNotifications(db: DbConnection, messageIds: string[], viewer: DiscussionViewer): Promise<DiscussionNotification[]> {
  if (!messageIds.length) return []
  const rows = await db.select({ message: messages, submission: submissions, sequence: revisions.sequence }).from(messages).innerJoin(submissions, eq(submissions.id, messages.submissionId)).innerJoin(revisions, eq(revisions.id, messages.sourceRevisionId)).where(and(inArray(messages.id, messageIds.slice(0, 100)), ne(messages.authorKey, discussionPrincipalKey(viewer.kind, viewer.id)), ...(viewer.kind === 'creator' ? [eq(submissions.creatorProfileId, viewer.id)] : []))).orderBy(asc(messages.ordinal))
  if (viewer.kind === 'staff') {
    const [staff] = await db.select().from(teamMembers).where(eq(teamMembers.id, viewer.id))
    if (!staff || staff.type !== 'human' || staff.status !== 'active' || !hasPagePermission(memberToView(staff), '/creator-space', 'view')) return []
  }
  const subscriptions = viewer.kind === 'staff' && rows.length ? await db.select().from(followers).where(and(eq(followers.staffId, viewer.id), inArray(followers.submissionId, rows.map(row => row.submission.id)))) : []
  return rows.filter(row => viewer.kind === 'creator' || subscriptions.some(f => f.submissionId === row.submission.id && row.message.ordinal > f.afterOrdinal)).map(row => ({ messageId: row.message.id, submissionId: row.submission.id, revisionId: row.message.sourceRevisionId, sequence: row.sequence, submissionCode: displayCreatorSpaceCode(row.submission.submissionCode), authorName: row.message.authorName, body: (row.message.body || discussionAttachmentShortLabel(parseDiscussionFrameAttachment(row.message.attachment)) || (row.message.attachment ? 'Lampiran frame' : '')).slice(0, 240), createdAt: row.message.createdAt }))
}
