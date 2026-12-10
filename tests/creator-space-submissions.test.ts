import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { creators, products, creatorPortalProfiles, creatorSpaceReviewEvents, creatorSpaceSubmissionRevisions, creatorSpaceSubmissions } from '@/db/schema'
import { createSubmission, reviseSubmission, reviewSubmission, submissionHistory, listSubmissions, hasDuplicateDriveFile, DuplicateDriveFileError } from '@/lib/creator-space-submissions'

describe('freelancer submission lifecycle', () => {
  it('rejects reuse of Drive file IDs across submissions and full revision history', async () => {
    const db = await createTestDb()
    await db.insert(creators).values([{ id: 'creator-a', name: 'Creator A', nameKey: 'creator-a', employmentStatus: 'freelance', dateJoin: '2026-10-01' }, { id: 'creator-b', name: 'Creator B', nameKey: 'creator-b', employmentStatus: 'freelance', dateJoin: '2026-10-01' }])
    await db.insert(creatorPortalProfiles).values([{ id: 'a', creatorId: 'creator-a', username: 'freelancer-a', passwordHash: 'synthetic' }, { id: 'b', creatorId: 'creator-b', username: 'freelancer-b', passwordHash: 'synthetic' }])
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })

    const original = await createSubmission(db, 'a', { brand: 'Brand', driveUrl: 'https://drive.google.com/file/d/DUPLICATE_FILE_001/view' })
    const differentLinkVariant = 'https://drive.google.com/open?id=DUPLICATE_FILE_001&usp=sharing'
    expect(await hasDuplicateDriveFile(db, differentLinkVariant)).toBe(true)
    await expect(createSubmission(db, 'b', { brand: 'Brand', driveUrl: differentLinkVariant })).rejects.toBeInstanceOf(DuplicateDriveFileError)

    const concurrent = await Promise.allSettled([
      createSubmission(db, 'a', { brand: 'Brand', driveUrl: 'https://drive.google.com/file/d/CONCURRENT_FILE_001/view' }),
      createSubmission(db, 'b', { brand: 'Brand', driveUrl: 'https://drive.google.com/open?id=CONCURRENT_FILE_001' }),
    ])
    expect(concurrent.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(concurrent.filter((result) => result.status === 'rejected' && result.reason instanceof DuplicateDriveFileError)).toHaveLength(1)

    const second = await createSubmission(db, 'b', { brand: 'Brand', driveUrl: 'https://drive.google.com/file/d/UNIQUE_FILE_002/view' })
    await reviseSubmission(db, original.id, 'a', { expectedRevision: 1, driveUrl: 'https://drive.google.com/file/d/UNIQUE_FILE_001/view' })
    await expect(reviseSubmission(db, second.id, 'b', { expectedRevision: 1, driveUrl: 'https://drive.google.com/uc?id=DUPLICATE_FILE_001&export=download' })).rejects.toBeInstanceOf(DuplicateDriveFileError)

    const secondRevisions = await db.select().from(creatorSpaceSubmissionRevisions).where(eq(creatorSpaceSubmissionRevisions.submissionId, second.id))
    expect(secondRevisions).toHaveLength(1)
    expect((await db.select().from(creatorSpaceSubmissions)).length).toBe(3)
    expect((await submissionHistory(db, original.id)).revisions).toHaveLength(2)
    expect((await submissionHistory(db, second.id)).revisions).toHaveLength(1)
  })

  it('edits only the latest version brand and link without rewriting older versions', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'a', creatorId: 'creator', username: 'creator', passwordHash: 'synthetic' })
    await db.insert(products).values([{ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' }, { id: 'q', name: 'Other', brand: 'Other Brand', photoFilename: 'q.jpg', shopeeLink: 'https://example.com', picName: 'PIC' }])
    const row = await createSubmission(db, 'a', { brand: 'Brand', driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view' })
    await reviseSubmission(db, row.id, 'a', { expectedRevision: 1, driveUrl: 'https://drive.google.com/file/d/FILE_ID_002/view' })
    await reviseSubmission(db, row.id, 'a', { expectedRevision: 2, mode: 'edit', brand: 'Other Brand', driveUrl: 'https://drive.google.com/file/d/FILE_ID_003/view' })
    const history = await submissionHistory(db, row.id, 'a')
    expect(history.revisions).toHaveLength(2)
    expect(history.revisions[0]).toMatchObject({ brand: 'Brand', driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view' })
    expect(history.revisions[1]).toMatchObject({ brand: 'Other Brand', driveUrl: 'https://drive.google.com/file/d/FILE_ID_003/view' })
    expect(history.submission).toMatchObject({ brand: 'Other Brand', latestSequence: 2, revision: 3 })
    await expect(reviseSubmission(db, row.id, 'a', { expectedRevision: 2, mode: 'edit', driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view' })).rejects.toThrow(/berubah/)
    await reviseSubmission(db, row.id, 'a', { expectedRevision: 3, mode: 'edit', brand: 'Brand', driveUrl: 'https://drive.google.com/file/d/FILE_ID_003/view' })
    await expect(reviseSubmission(db, row.id, 'a', { expectedRevision: 4, mode: 'edit', brand: 'Unknown', driveUrl: 'https://drive.google.com/file/d/FILE_ID_003/view' })).rejects.toThrow(/Brand/)
  })

  it('isolates owners and preserves revisions and rejection decisions', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'a', creatorId: 'creator', username: 'freelancer', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    const row = await createSubmission(db, 'a', { title: 'Edited content', brand: 'Brand', completedOn: '2026-10-01', driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view' })
    const untitled = await createSubmission(db, 'a', { brand: 'Brand', driveUrl: 'https://drive.google.com/file/d/FILE_ID_004/view?usp=sharing' })
    expect(untitled.title).toBe(untitled.submissionCode)
    expect(untitled.completedOn).toBeNull()
    expect(untitled.createdAt).toBeTruthy()
    expect((await submissionHistory(db, untitled.id, 'a')).revisions[0].driveUrl).toBe('https://drive.google.com/file/d/FILE_ID_004/view')
    expect(row.status).toBe('need_review')
    expect(await listSubmissions(db, { ownerId: 'b' })).toEqual([])
    await expect(submissionHistory(db, row.id, 'b')).rejects.toThrow()
    await reviseSubmission(db, row.id, 'a', { expectedRevision: 1, driveUrl: 'https://drive.google.com/file/d/FILE_ID_002/view' })
    await expect(reviewSubmission(db, row.id, { expectedRevision: 1, decision: 'approved', reason: '', reviewerId: null, reviewerName: 'Admin' })).rejects.toThrow(/berubah/)
    await reviewSubmission(db, row.id, { expectedRevision: 2, decision: 'rejected', reason: 'Perbaiki warna', reviewerId: null, reviewerName: 'Admin' })
    await reviseSubmission(db, row.id, 'a', { expectedRevision: 3, driveUrl: 'https://drive.google.com/file/d/FILE_ID_003/view' })
    expect((await submissionHistory(db, row.id, 'a')).submission.status).toBe('need_review')
    await reviewSubmission(db, row.id, { expectedRevision: 4, decision: 'approved', reason: '', reviewerId: null, reviewerName: 'Admin' })
    await expect(reviseSubmission(db, row.id, 'a', { expectedRevision: 5, driveUrl: 'https://drive.google.com/file/d/FILE_ID_004/view' })).rejects.toThrow()
    const history = await submissionHistory(db, row.id, 'a')
    expect(history.revisions).toHaveLength(3)
    expect(history.reviews).toHaveLength(2)
    expect(history.reviews.some((review) => review.reason === 'Perbaiki warna')).toBe(true)
    expect(history.submission.status).toBe('approved')
    expect(history.submission.completedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('sets Tanggal Selesai (completedOn) strictly from the WIB approval date, including historical approved rows', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'a', creatorId: 'creator', username: 'freelancer', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })

    const item = await createSubmission(db, 'a', {
      brand: 'Brand',
      driveUrl: 'https://drive.google.com/file/d/FILE_APPROVAL_DATE_01/view',
    })

    // Unapproved (`need_review` and `rejected`) submissions have null Tanggal Selesai.
    expect((await listSubmissions(db))[0]?.completedOn).toBeNull()
    await reviewSubmission(db, item.id, {
      expectedRevision: 1,
      decision: 'rejected',
      reason: 'Revisi hook',
      reviewerId: null,
      reviewerName: 'Admin',
    })
    expect((await listSubmissions(db))[0]?.completedOn).toBeNull()

    await reviseSubmission(db, item.id, 'a', {
      expectedRevision: 2,
      driveUrl: 'https://drive.google.com/file/d/FILE_APPROVAL_DATE_02/view',
    })
    await reviewSubmission(db, item.id, {
      expectedRevision: 3,
      decision: 'approved',
      reason: '',
      reviewerId: null,
      reviewerName: 'Admin',
    })

    // Simulate a historical approved row whose `completed_on` column was NULL in DB
    // and whose approval occurred at 18:30 UTC on Dec 3 (= 01:30 WIB on Dec 4).
    await db
      .update(creatorSpaceSubmissions)
      .set({ completedOn: null })
      .where(eq(creatorSpaceSubmissions.id, item.id))
    await db
      .update(creatorSpaceReviewEvents)
      .set({ occurredAt: '2026-12-03T18:30:00.000Z' })
      .where(eq(creatorSpaceReviewEvents.submissionId, item.id))

    const listed = await listSubmissions(db)
    expect(listed[0]?.completedOn).toBe('2026-12-04')
    expect((await submissionHistory(db, item.id)).submission.completedOn).toBe('2026-12-04')
  })
})
