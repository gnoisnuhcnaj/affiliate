import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, products } from '@/db/schema'
import { createSubmission, listSubmissions, reviseSubmission, reviewSubmission, submissionHistory } from '@/lib/creator-space-submissions'
import { listCreatorProfiles, updateCreatorProfile } from '@/lib/api-creator-profiles'
import { formatCreatorCode, formatSubmissionCode } from '@/lib/creator-space-types'

describe('stable owner-prefixed freelance codes', () => {
  it('numbers submissions per owner atomically and never truncates larger numbers', async () => {
    const db = await createTestDb()
    for (const id of ['a', 'b']) {
      await db.insert(creators).values({ id, name: id, nameKey: id, employmentStatus: 'freelance', dateJoin: '2026-10-01' })
      await db.insert(creatorPortalProfiles).values({ id, creatorId: id, username: `user-${id}`, passwordHash: 'synthetic' })
    }
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    const input = { title: 'Edited', brand: 'Brand', completedOn: '2026-10-01', driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view' }
    await Promise.all([createSubmission(db, 'a', input), createSubmission(db, 'a', input)])
    await createSubmission(db, 'b', input)
    const a = await listSubmissions(db, { ownerId: 'a' }), b = await listSubmissions(db, { ownerId: 'b' })
    expect(new Set(a.map((row) => row.submissionCode))).toEqual(new Set(['FR-001-0001', 'FR-001-0002']))
    expect(b[0].submissionCode).toBe('FR-002-0001')
    expect((await listCreatorProfiles(db)).map((row) => row.freelancerCode)).toEqual(['FR-001', 'FR-002'])
    const submission = a[0]
    await reviseSubmission(db, submission.id, 'a', { expectedRevision: submission.revision, driveUrl: 'https://drive.google.com/file/d/REVISED_FILE_001/view' })
    const history = await submissionHistory(db, submission.id, 'a')
    expect(history.submission.submissionCode).toBe(submission.submissionCode)
    expect(history.revisions).toHaveLength(2)
    await reviewSubmission(db, submission.id, { expectedRevision: history.submission.revision, decision: 'approved', reason: '', reviewerId: null, reviewerName: 'Reviewer' })
    await updateCreatorProfile(db, 'a', { expectedRevision: 1, username: 'renamed-a', archived: true })
    expect((await listCreatorProfiles(db)).find((row) => row.id === 'a')?.freelancerCode).toBe('FR-001')
    expect((await submissionHistory(db, submission.id, 'a')).submission.submissionCode).toBe(submission.submissionCode)
    await expect(submissionHistory(db, submission.id, 'b')).rejects.toThrow('Kiriman tidak ditemukan')
    expect(formatCreatorCode(1000)).toBe('FR-1000')
    expect(formatSubmissionCode(1000, 10000)).toBe('FR-1000-10000')
  })
})
