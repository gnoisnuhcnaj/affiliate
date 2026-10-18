import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators, freelancerProfiles, freelanceSubmissions, freelanceImportAttempts, products, teamMembers, contents, tagRegistry, contentTags } from '@/db/schema'
import { createSubmission, reviewSubmission } from '@/lib/freelance-submissions'
import { registerFreelanceContent } from '@/lib/freelance-content-import'
describe('approved submission to library handoff', () => {
  it('imports once and preserves Creator using fake media/storage', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(freelancerProfiles).values({ id: 'a', creatorId: 'creator', username: 'freelancer', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    await db.insert(teamMembers).values({ id: 'pic', name: 'PIC', type: 'human', status: 'active' })
    const row = await createSubmission(db, 'a', { title: 'Edited', brand: 'Brand', completedOn: '2026-10-01', driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view' })
    await db.insert(tagRegistry).values({ id: 'tag', name: 'Campaign', nameKey: 'campaign', color: 'blue' })
    const input = { tagIds: ['tag'], expectedRevision: 2, productIds: ['p'], picMemberId: 'pic', creationMethod: 're_edit_asset' }
    const upload = vi.fn(async () => {}), download = vi.fn(async () => ({ filename: '/fake/media.jpg', size: 100, mime: 'image/jpeg', extension: 'jpg', kind: 'photo' as const, cleanup: async () => {} }))
    await expect(registerFreelanceContent(db, row.id, input, { download, upload, storageReady: () => true })).rejects.toThrow(/Approve/)
    await reviewSubmission(db, row.id, { expectedRevision: 1, decision: 'approved', reason: '', reviewerId: null, reviewerName: 'Admin' })
    await expect(registerFreelanceContent(db, row.id, { ...input, tagIds: ['missing'] }, { download, upload, storageReady: () => true })).rejects.toThrow('Tag belum terdaftar')
    expect(upload).not.toHaveBeenCalled()
    const remove = vi.fn(async () => {})
    const failedUpload = vi.fn(async () => { throw new Error('temporary storage failure') })
    await expect(registerFreelanceContent(db, row.id, input, { download, upload: failedUpload, remove, storageReady: () => true })).rejects.toThrow(/diimpor/)
    expect(remove).toHaveBeenCalledTimes(1)
    expect((await db.select().from(freelanceImportAttempts))[0].status).toBe('failed')
    expect(await db.select().from(contents)).toHaveLength(0)
    download.mockClear()
    const first = await registerFreelanceContent(db, row.id, input, { download, upload, storageReady: () => true })
    const second = await registerFreelanceContent(db, row.id, input, { download, upload, storageReady: () => true })
    expect(await db.select().from(contentTags)).toMatchObject([{ contentId: first.contentId, tagId: 'tag', position: 0 }])
    expect(first.contentId).toBe(second.contentId)
    expect(upload).toHaveBeenCalledTimes(1); expect(download).toHaveBeenCalledTimes(1)
    expect(await db.select().from(contents)).toHaveLength(1)
    expect((await db.select().from(contents))[0]).toMatchObject({ creatorId: 'creator', jenis: 'single_photo', picMemberId: 'pic' })
    expect((await db.select().from(freelanceSubmissions))[0].linkedContentId).toBe(first.contentId)
  })
})
