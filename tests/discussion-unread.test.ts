import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { appSettings, creators, creatorPortalProfiles, products, teamMembers, creatorSpaceSubmissionRevisions, creatorSpaceDiscussionReads } from '@/db/schema'
import { createSubmission, submissionHistory, reviewSubmission } from '@/lib/creator-space-submissions'
import { postDiscussionMessage } from '@/lib/creator-space-discussion'
import { discussionReadPost } from '@/lib/discussion-read-route'
import { markDiscussionRead, unreadDiscussionCounts } from '@/lib/discussion-unread'

describe('discussion read receipts', () => {
  it('excludes historical and own messages, isolates viewers, and never regresses a receipt', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'profile', creatorId: 'creator', username: 'creator', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'product', name: 'Product', brand: 'Brand', photoFilename: 'photo.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    await db.insert(teamMembers).values([
      { id: 'staff-a', name: 'A', type: 'human', role: 'editor', status: 'active' },
      { id: 'staff-b', name: 'B', type: 'human', role: 'editor', status: 'active' },
      { id: 'staff-c', name: 'C', type: 'human', role: 'editor', status: 'active' },
    ])
    const row = await createSubmission(db, 'profile', { brand: 'Brand', driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view' })
    const revision = (await submissionHistory(db, row.id)).revisions[0]
    const author = { kind: 'creator' as const, id: 'profile', name: 'Creator' }
    const first = await postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'Historical', requestId: 'historical-request' }, author)
    await db.update(appSettings).set({ value: '2' }).where(eq(appSettings.key, 'discussion_unread_baseline'))
    const second = await postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'New', requestId: 'new-request' }, author)
    const viewer = { kind: 'staff' as const, id: 'staff-a' }
    expect((await unreadDiscussionCounts(db, [row.id], viewer)).get(row.id)?.unreadDiscussionCount).toBe(1)
    expect((await unreadDiscussionCounts(db, [row.id], author)).size).toBe(0)
    expect(await markDiscussionRead(db, row.id, revision.id, second.id, viewer)).toMatchObject({ advanced: true })
    expect(await markDiscussionRead(db, row.id, revision.id, first.id, viewer)).toMatchObject({ advanced: false })
    expect((await unreadDiscussionCounts(db, [row.id], viewer)).size).toBe(0)
    expect((await unreadDiscussionCounts(db, [row.id], { kind: 'staff', id: 'staff-b' })).get(row.id)?.unreadDiscussionCount).toBe(1)
    const url = 'http://localhost/api/messages/read'
    const request = (body: unknown, origin = 'http://localhost') => new Request(url, { method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    expect((await discussionReadPost(request({ revisionId: revision.id, throughMessageId: second.id }, 'https://evil.example'), db, row.id, viewer)).status).toBe(403)
    expect((await discussionReadPost(request({ revisionId: revision.id, throughMessageId: second.id, viewer: 'staff-b' }), db, row.id, viewer)).status).toBe(400)
    expect((await discussionReadPost(request({ revisionId: revision.id, throughMessageId: 'x'.repeat(2000) }), db, row.id, viewer)).status).toBe(400)
    expect((await discussionReadPost(request({ revisionId: 'wrong', throughMessageId: second.id }), db, row.id, viewer)).status).toBe(404)
    expect((await discussionReadPost(request({ revisionId: revision.id, throughMessageId: second.id }), db, row.id, viewer)).status).toBe(200)
    await expect(markDiscussionRead(db, row.id, 'wrong-room', second.id, viewer)).rejects.toThrow()
    await expect(markDiscussionRead(db, row.id, revision.id, second.id, { kind: 'creator', id: 'other' })).rejects.toThrow()
    await db.insert(creatorSpaceSubmissionRevisions).values({ id: 'second-revision', submissionId: row.id, sequence: 2, driveUrl: revision.driveUrl, title: row.title, brand: row.brand })
    const third = await postDiscussionMessage(db, row.id, { revisionId: 'second-revision', body: 'Another version', requestId: 'second-version-request' }, author)
    const fourth = await postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'Arrived after receipt', requestId: 'later-message-request' }, author)
    expect((await unreadDiscussionCounts(db, [row.id], viewer)).get(row.id)).toEqual({ unreadDiscussionCount: 2, firstUnreadRevisionId: 'second-revision', unreadDiscussionAuthors: [{ kind: 'creator', id: 'profile', name: 'Creator', count: 2, firstUnreadRevisionId: 'second-revision' }] })
    await markDiscussionRead(db, row.id, 'second-revision', third.id, viewer)
    expect((await unreadDiscussionCounts(db, [row.id], viewer)).get(row.id)).toEqual({ unreadDiscussionCount: 1, firstUnreadRevisionId: revision.id, unreadDiscussionAuthors: [{ kind: 'creator', id: 'profile', name: 'Creator', count: 1, firstUnreadRevisionId: revision.id }] })
    // `staff-c` participates in the thread before `staff-b` approves, so `staff-c` becomes a follower while `staff-a` remains a non-follower
    await postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'Checking hook timing', requestId: 'staff-c-follow-comment' }, { kind: 'staff', id: 'staff-c', name: 'C' })
    await postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'Ready for final check', requestId: 'creator-pre-approve' }, author)

    await reviewSubmission(db, row.id, { expectedRevision: 1, decision: 'approved', reason: '', reviewerId: 'staff-b', reviewerName: 'B', requestId: 'review-new-message' })
    // Creator sees unread messages from staff-c comment + staff-b Approve
    expect((await unreadDiscussionCounts(db, [row.id], author)).get(row.id)?.unreadDiscussionCount).toBe(2)
    const reviewMessage = (await import('@/lib/creator-space-discussion').then(module => module.listDiscussionMessages(db, row.id, { revisionId: revision.id }))).messages.at(-1)!
    await markDiscussionRead(db, row.id, revision.id, reviewMessage.id, author)
    expect((await db.select().from(creatorSpaceDiscussionReads).where(eq(creatorSpaceDiscussionReads.viewerKey, 'freelancer:profile')))).toHaveLength(1)

    // 1. Approving staff (`staff-b`) has 0 unread
    expect((await unreadDiscussionCounts(db, [row.id], { kind: 'staff', id: 'staff-b' })).size).toBe(0)
    // 2. Non-following staff (`staff-a`) has 0 unread once teammate `staff-b` handled/approved the submission
    expect((await unreadDiscussionCounts(db, [row.id], viewer)).size).toBe(0)
    // 3. Following staff (`staff-c`) receives unread updates from Creator's reply + `staff-b`'s approval
    const followerUnread = (await unreadDiscussionCounts(db, [row.id], { kind: 'staff', id: 'staff-c' })).get(row.id)!
    expect(followerUnread.unreadDiscussionAuthors.map(person => [person.kind, person.id, person.count])).toEqual([['creator', 'profile', 1], ['staff', 'staff-b', 1]])
    expect(followerUnread.unreadDiscussionAuthors.reduce((sum, person) => sum + person.count, 0)).toBe(followerUnread.unreadDiscussionCount)

    // 4. If Creator sends a brand-new follow-up message AFTER approval, Shared Team Queue lights up again for non-following staff too
    await postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'Terima kasih kak, apakah ada brief posting?', requestId: 'creator-post-approve-question' }, author)
    expect((await unreadDiscussionCounts(db, [row.id], viewer)).get(row.id)?.unreadDiscussionCount).toBe(1)
    expect((await unreadDiscussionCounts(db, [row.id], { kind: 'staff', id: 'staff-b' })).get(row.id)?.unreadDiscussionCount).toBe(1)
    await db.update(teamMembers).set({ role: 'viewer' }).where(eq(teamMembers.id, 'staff-a'))
    await expect(markDiscussionRead(db, row.id, revision.id, fourth.id, viewer)).rejects.toThrow()
    await db.delete(appSettings).where(eq(appSettings.key, 'discussion_unread_baseline'))
    await expect(unreadDiscussionCounts(db, [row.id], viewer)).rejects.toThrow('belum dikonfigurasi')
  })
})
