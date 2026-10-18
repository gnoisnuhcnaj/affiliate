import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators, freelancerProfiles, products, teamMembers } from '@/db/schema'
import { createSubmission, reviewSubmission, submissionHistory } from '@/lib/freelance-submissions'
import { freelancePaymentLabel } from '@/lib/freelance-types'
import { markFreelancePaid } from '@/lib/freelance-payment'

describe('manual freelance payment', () => {
  it('shows readiness only after approval', () => {
    expect(freelancePaymentLabel({ status: 'need_review', paidAt: null })).toBeNull()
    expect(freelancePaymentLabel({ status: 'rejected', paidAt: null })).toBeNull()
    expect(freelancePaymentLabel({ status: 'approved', paidAt: null })).toBe('Ready To Pay')
    expect(freelancePaymentLabel({ status: 'approved', paidAt: '2026-10-17T00:00:00Z' })).toBe('PAID')
  })
  it('requires approved work and active reviewers, then records payment once', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'c', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(freelancerProfiles).values({ id: 'f', creatorId: 'c', username: 'freelancer', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    await db.insert(teamMembers).values([{ id: 'editor', name: 'Editor', role: 'editor', type: 'human', status: 'active' }, { id: 'viewer', name: 'Viewer', role: 'viewer', type: 'human', status: 'active' }])
    const row = await createSubmission(db, 'f', { title: 'Edit', brand: 'Brand', completedOn: '2026-10-01', driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view' })
    await expect(markFreelancePaid(db, row.id, 1, 'editor')).rejects.toThrow(/Approve/)
    await reviewSubmission(db, row.id, { expectedRevision: 1, decision: 'approved', reason: '', reviewerId: null, reviewerName: 'Reviewer' })
    await expect(markFreelancePaid(db, row.id, 2, 'viewer')).rejects.toThrow()
    await expect(markFreelancePaid(db, row.id, 1, 'editor')).rejects.toThrow(/berubah/)
    await Promise.all([markFreelancePaid(db, row.id, 2, 'editor'), markFreelancePaid(db, row.id, 2, 'editor')])
    const first = await submissionHistory(db, row.id, 'f')
    expect(first.submission).toMatchObject({ status: 'approved', paidByMemberId: 'editor', paidByName: 'Editor', revision: 3 })
    expect(first.submission.paidAt).toBeTruthy()
    await markFreelancePaid(db, row.id, 2, 'editor')
    expect((await submissionHistory(db, row.id, 'f')).submission.paidAt).toBe(first.submission.paidAt)
    expect(first.reviews).toHaveLength(1)
  })
})
