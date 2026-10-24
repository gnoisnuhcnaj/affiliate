import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators, freelancerProfiles, freelanceSubmissions, freelanceImportAttempts, products, teamMembers, contents, tagRegistry, contentTags } from '@/db/schema'
import { createSubmission, reviewSubmission } from '@/lib/freelance-submissions'
import { registerFreelanceContent, stageFreelanceMedia, getFreelanceMediaStatus } from '@/lib/freelance-content-import'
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
    const upload = vi.fn(async () => {
      const status = await getFreelanceMediaStatus(db, row.id, 2)
      if (status.status === 'importing') expect(status.progress?.stage).toBe('uploading')
    }), download = vi.fn(async () => ({ filename: '/fake/media.jpg', size: 100, mime: 'image/jpeg', extension: 'jpg', kind: 'photo' as const, cleanup: async () => {} }))
    await expect(stageFreelanceMedia(db, row.id, 2, { download, upload, storageReady: () => true })).rejects.toThrow(/Approve/)
    await reviewSubmission(db, row.id, { expectedRevision: 1, decision: 'approved', reason: '', reviewerId: null, reviewerName: 'Admin' })
    expect(await getFreelanceMediaStatus(db, row.id, 2)).toEqual({ status: 'idle' })
    const failedDownload = vi.fn(async () => { throw new Error('temporary download failure') })
    const failed = await stageFreelanceMedia(db, row.id, 2, { download: failedDownload, upload, storageReady: () => true })
    expect(failed.status).toBe('failed')
    expect((await db.select().from(freelanceImportAttempts))[0].status).toBe('failed')
    expect(await db.select().from(contents)).toHaveLength(0)
    download.mockClear()
    const staged = await stageFreelanceMedia(db, row.id, 2, { download, upload, storageReady: () => true })
    expect(staged.status).toBe('ready')
    if (staged.status !== 'ready') throw new Error('Upload not ready')
    expect(staged.previewUrl).toMatch(/^\/photos\//)
    expect(await db.select().from(contents)).toHaveLength(0)
    expect((await db.select().from(freelanceSubmissions))[0].linkedContentId).toBeNull()
    expect(await getFreelanceMediaStatus(db, row.id, 2)).toEqual(staged)
    expect(await stageFreelanceMedia(db, row.id, 2, { download, upload, storageReady: () => true })).toEqual(staged)
    await expect(registerFreelanceContent(db, row.id, { ...input, attemptId: staged.attemptId, tagIds: ['missing'] })).rejects.toThrow('Tag belum terdaftar')
    await expect(registerFreelanceContent(db, 'other-submission', { ...input, attemptId: staged.attemptId })).rejects.toThrow()
    const copied = new Set<string>()
    const copy = vi.fn(async (_source: string, target: string) => { copied.add(target) })
    const identity = async (key: string) => key.startsWith('staging/') || copied.has(key) ? { etag: 'synthetic-etag', size: 100, contentType: key.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg' } : null
    await expect(registerFreelanceContent(db, row.id, { ...input, attemptId: staged.attemptId, picMemberId: 'missing-pic' }, { copy, identity })).rejects.toThrow(/PIC/)
    expect(copy).not.toHaveBeenCalled()
    const first = await registerFreelanceContent(db, row.id, { ...input, attemptId: staged.attemptId }, { copy, identity })
    expect(copy).toHaveBeenCalledTimes(1)
    const second = await registerFreelanceContent(db, row.id, { ...input, attemptId: staged.attemptId })
    expect(await db.select().from(contentTags)).toMatchObject([{ contentId: first.contentId, tagId: 'tag', position: 0 }])
    expect(first.contentId).toBe(second.contentId)
    expect(upload).toHaveBeenCalledTimes(1); expect(download).toHaveBeenCalledTimes(1)
    expect(await db.select().from(contents)).toHaveLength(1)
    expect((await db.select().from(contents))[0]).toMatchObject({ creatorId: 'creator', jenis: 'single_photo', picMemberId: 'pic' })
    expect((await db.select().from(freelanceSubmissions))[0].linkedContentId).toBe(first.contentId)
    expect(await getFreelanceMediaStatus(db, row.id, 2)).toEqual({ status: 'completed', contentId: first.contentId })

    const makeApproved = async () => {
      const submission = await createSubmission(db, 'a', { brand: 'Brand', driveUrl: 'https://drive.google.com/file/d/FILE_ID_002/view' })
      await reviewSubmission(db, submission.id, { expectedRevision: 1, decision: 'approved', reason: '', reviewerId: null, reviewerName: 'Admin' })
      return submission
    }
    const unknownSource = await makeApproved()
    const uncertainUpload = vi.fn(async () => { throw new Error('lost storage response') })
    const uncertain = await stageFreelanceMedia(db, unknownSource.id, 2, { download, upload: uncertainUpload, probe: async () => ({ status: 'missing' }), storageReady: () => true })
    expect(uncertain.status).toBe('unknown')
    await stageFreelanceMedia(db, unknownSource.id, 2, { download, upload: uncertainUpload, storageReady: () => true })
    expect(uncertainUpload).toHaveBeenCalledTimes(1)

    const videoSource = await makeApproved()
    let releaseUpload: (() => void) | undefined
    let uploadEntered: (() => void) | undefined
    const entered = new Promise<void>((resolve) => { uploadEntered = resolve })
    const blocked = new Promise<void>((resolve) => { releaseUpload = resolve })
    const videoDownload = vi.fn(async () => ({ filename: '/fake/video.mp4', size: 100, mime: 'video/mp4', extension: 'mp4', kind: 'video' as const, cleanup: async () => {} }))
    const slowUpload = vi.fn(async () => { uploadEntered?.(); await blocked })
    const uploading = stageFreelanceMedia(db, videoSource.id, 2, { download: videoDownload, upload: slowUpload, storageReady: () => true })
    await entered
    expect((await stageFreelanceMedia(db, videoSource.id, 2, { download: videoDownload, upload: slowUpload, storageReady: () => true })).status).toBe('importing')
    releaseUpload?.()
    const videoReady = await uploading
    expect(videoReady.status).toBe('ready')
    if (videoReady.status !== 'ready') throw new Error('Video not ready')
    expect(videoReady.previewUrl).toMatch(/^\/videos\//)
    expect(slowUpload).toHaveBeenCalledTimes(1)
    const videoContent = await registerFreelanceContent(db, videoSource.id, { ...input, attemptId: videoReady.attemptId }, { copy, identity })
    expect((await db.select().from(contents).where(eq(contents.id, videoContent.contentId)))[0]).toMatchObject({ jenis: 'reel', filename: '', videoFilename: expect.any(String) })

    const staleSource = await makeApproved()
    const staleReady = await stageFreelanceMedia(db, staleSource.id, 2, { download, upload, storageReady: () => true })
    if (staleReady.status !== 'ready') throw new Error('Staging failed')
    await db.update(freelanceSubmissions).set({ revision: 3 }).where(eq(freelanceSubmissions.id, staleSource.id))
    expect((await getFreelanceMediaStatus(db, staleSource.id, 3)).status).toBe('stale')
    await expect(registerFreelanceContent(db, staleSource.id, { ...input, expectedRevision: 3, attemptId: staleReady.attemptId })).rejects.toThrow(/Versi upload/)
  })
})
