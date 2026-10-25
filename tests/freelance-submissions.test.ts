import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators, products, creatorPortalProfiles } from '@/db/schema'
import { createSubmission, reviseSubmission, reviewSubmission, submissionHistory, listSubmissions } from '@/lib/creator-space-submissions'

describe('freelancer submission lifecycle', () => {
  it('isolates owners and preserves revisions and rejection decisions', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'a', creatorId: 'creator', username: 'freelancer', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    const row = await createSubmission(db, 'a', { title: 'Edited content', brand: 'Brand', completedOn: '2026-10-01', driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view' })
    const untitled = await createSubmission(db, 'a', { brand: 'Brand', driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view?usp=sharing' })
    expect(untitled.title).toBe(untitled.submissionCode)
    expect(untitled.completedOn).toBeNull()
    expect(untitled.createdAt).toBeTruthy()
    expect((await submissionHistory(db, untitled.id, 'a')).revisions[0].driveUrl).toBe('https://drive.google.com/file/d/FILE_ID_001/view')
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
  })
})
