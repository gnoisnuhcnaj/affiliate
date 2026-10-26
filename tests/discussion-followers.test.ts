import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, products, teamMembers, creatorSpaceDiscussionFollowers } from '@/db/schema'
import { createSubmission, reviewSubmission, submissionHistory, listSubmissions } from '@/lib/creator-space-submissions'
import { postDiscussionMessage } from '@/lib/creator-space-discussion'
import { discussionNotifications } from '@/lib/discussion-followers'

describe('discussion followers and recipients', () => {
  it('subscribes reviewers and commenters atomically and isolates live recipients', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'c', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'f', creatorId: 'c', username: 'creator', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    await db.insert(teamMembers).values(['a','b','z'].map(id => ({ id, name: id, type: 'human', role: 'editor', status: 'active' })))
    const row = await createSubmission(db, 'f', { brand: 'Brand', driveUrl: 'drive.google.com/file/d/FILE_ID_001/view' })
    const revision = (await submissionHistory(db, row.id)).revisions[0]
    const owner = { kind: 'creator' as const, id: 'f', name: 'Creator' }
    const early = await postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'Before followers', requestId: 'before-followers' }, owner)
    const review = { expectedRevision: 1, decision: 'approved' as const, reason: '', reviewerId: 'a', reviewerName: 'a', requestId: 'review-followers' }
    await reviewSubmission(db, row.id, review); await reviewSubmission(db, row.id, review)
    await expect(reviewSubmission(db, row.id, { ...review, reviewerId: 'z', requestId: 'stale-review' })).rejects.toThrow()
    expect(await db.select().from(creatorSpaceDiscussionFollowers)).toHaveLength(1)
    const subscribedHistory = await submissionHistory(db, row.id, 'f')
    expect(subscribedHistory.subscriptions).toHaveLength(1)
    expect(subscribedHistory.subscriptions[0]).toMatchObject({ staffId: 'a', name: 'a' })
    expect(subscribedHistory.subscriptions[0].occurredAt).toBe((await db.select().from(creatorSpaceDiscussionFollowers))[0].createdAt)
    expect(await discussionNotifications(db, [early.id], { kind: 'staff', id: 'a' })).toHaveLength(0)
    const comment = await postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'Comment from b', requestId: 'comment-follower' }, { kind: 'staff', id: 'b', name: 'b' })
    const incoming = await postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'Owner reply', requestId: 'owner-reply-message' }, owner)
    expect(await discussionNotifications(db, [incoming.id], { kind: 'staff', id: 'a' })).toHaveLength(1)
    expect(await discussionNotifications(db, [incoming.id], { kind: 'staff', id: 'b' })).toHaveLength(1)
    expect(await discussionNotifications(db, [incoming.id], { kind: 'staff', id: 'z' })).toHaveLength(0)
    expect(await discussionNotifications(db, [incoming.id], owner)).toHaveLength(0)
    expect(await discussionNotifications(db, [comment.id], owner)).toHaveLength(1)
    expect(await discussionNotifications(db, [comment.id], { kind: 'creator', id: 'other' })).toHaveLength(0)
    expect((await listSubmissions(db, { ownerId: 'f' }))[0].followers).toHaveLength(3)
    await db.update(teamMembers).set({ allowedPages: ['/content'] }).where(eq(teamMembers.id, 'a'))
    expect(await discussionNotifications(db, [incoming.id], { kind: 'staff', id: 'a' })).toHaveLength(0)
  })
})
