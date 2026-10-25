import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, products, teamMembers } from '@/db/schema'
import { createSubmission, reviseSubmission, reviewSubmission, submissionHistory } from '@/lib/creator-space-submissions'
import { listDiscussionMessages, postDiscussionMessage } from '@/lib/creator-space-discussion'

describe('structured discussion status events', () => {
  it('emits submitted/review/revised events in their own room without guessing chat text', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'c', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'f', creatorId: 'c', username: 'creator', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    await db.insert(teamMembers).values({ id: 'staff', name: 'Reviewer', type: 'human', role: 'editor', status: 'active' })
    const row = await createSubmission(db, 'f', { brand: 'Brand', driveUrl: 'drive.google.com/file/d/FILE_ID_001/view' })
    const revision = (await submissionHistory(db, row.id)).revisions[0]
    expect((await listDiscussionMessages(db, row.id)).messages[0]).toMatchObject({ authorName: 'Creator', statusEvent: { status: 'need_review', kind: 'submitted' } })
    await postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'Approve', requestId: 'ordinary-comment' }, { kind: 'freelancer', id: 'f', name: 'Creator' })
    const review = { expectedRevision: 1, decision: 'rejected' as const, reason: 'Perbaiki pembuka', reviewerId: 'staff', reviewerName: 'Reviewer', requestId: 'review-status' }
    await reviewSubmission(db, row.id, review); await reviewSubmission(db, row.id, review)
    const messages = (await listDiscussionMessages(db, row.id, { revisionId: revision.id })).messages
    expect(messages).toHaveLength(3)
    expect(messages[1].statusEvent).toBeNull()
    expect(messages[2].statusEvent).toEqual({ status: 'rejected', reason: 'Perbaiki pembuka' })
    await reviseSubmission(db, row.id, 'f', { expectedRevision: 2, driveUrl: 'drive.google.com/file/d/FILE_ID_002/view' })
    const newest = (await submissionHistory(db, row.id)).revisions[1]
    expect((await listDiscussionMessages(db, row.id, { revisionId: newest.id })).messages).toMatchObject([{ statusEvent: { status: 'need_review', kind: 'revised' }, sequence: 2 }])
    await expect(reviseSubmission(db, row.id, 'f', { expectedRevision: 2, driveUrl: 'drive.google.com/file/d/FILE_ID_003/view' })).rejects.toThrow()
  })
})
