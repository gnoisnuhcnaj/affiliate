import { describe, expect, it } from 'vitest'
import { eq, sql } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, products, teamMembers, creatorSpaceDiscussionFollowers, creatorSpaceDiscussionMessages, creatorSpaceReviewEvents, creatorSpaceSubmissions } from '@/db/schema'
import { createSubmission, reviewSubmission, submissionHistory } from '@/lib/creator-space-submissions'
import { listDiscussionMessages } from '@/lib/creator-space-discussion'

describe('atomic review and chat', () => {
  it('deduplicates sends and rolls back review when chat persistence fails', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'c', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'f', creatorId: 'c', username: 'creator', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    await db.insert(teamMembers).values({ id: 'staff', name: 'Reviewer', type: 'human', role: 'editor', status: 'active' })
    let submissionNumber = 0
    const create = () => createSubmission(db, 'f', { brand: 'Brand', driveUrl: `drive.google.com/file/d/FILE_ID_${String(++submissionNumber).padStart(3, '0')}/view` })
    const row = await create()
    const input = { expectedRevision: 1, decision: 'rejected' as const, reason: 'Perbaiki warna', reviewerId: 'staff', reviewerName: 'Untrusted name', requestId: 'review-request-001' }
    await reviewSubmission(db, row.id, input)
    await reviewSubmission(db, row.id, input)
    const history = await submissionHistory(db, row.id, 'f')
    expect(history.reviews).toHaveLength(1)
    expect(history.reviews[0].messageId).toBeTruthy()
    const page = await listDiscussionMessages(db, row.id, { ownerId: 'f' })
    expect(page.messages).toHaveLength(2)
    expect(page.messages[1]).toMatchObject({ body: 'Need Revise\nPerbaiki warna', authorName: 'Reviewer', reviewEventId: history.reviews[0].id })
    await expect(reviewSubmission(db, row.id, { ...input, reason: 'Changed' })).rejects.toThrow()
    await expect(reviewSubmission(db, row.id, { ...input, expectedRevision: 2 })).rejects.toThrow()
    const approved = await create()
    await reviewSubmission(db, approved.id, { ...input, decision: 'approved', reason: '', requestId: 'review-request-002' })
    expect((await listDiscussionMessages(db, approved.id)).messages[1].body).toBe('Approve')
    const rollback = await create()
    await db.execute(sql`CREATE FUNCTION reject_review_chat_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.review_event_id IS NOT NULL THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$`)
    await db.execute(sql`CREATE TRIGGER reject_review_chat_test BEFORE INSERT ON freelance_discussion_messages FOR EACH ROW EXECUTE FUNCTION reject_review_chat_test()`)
    await expect(reviewSubmission(db, rollback.id, { ...input, requestId: 'review-request-003' })).rejects.toThrow()
    expect((await db.select().from(creatorSpaceDiscussionFollowers).where(eq(creatorSpaceDiscussionFollowers.submissionId, rollback.id)))).toHaveLength(0)
    expect((await db.select().from(creatorSpaceReviewEvents).where(eq(creatorSpaceReviewEvents.submissionId, rollback.id)))).toHaveLength(0)
    expect((await db.select().from(creatorSpaceDiscussionMessages).where(eq(creatorSpaceDiscussionMessages.submissionId, rollback.id)))).toHaveLength(1)
    expect((await db.select().from(creatorSpaceSubmissions).where(eq(creatorSpaceSubmissions.id, rollback.id)))[0].status).toBe('need_review')
  })
})
