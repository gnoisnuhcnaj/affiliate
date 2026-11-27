import { eq, asc } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, products, teamMembers, contents, contentSlides, stagedMediaUploads, creatorSpaceSubmissionRevisions } from '@/db/schema'
import { createSubmission, reviseSubmission, reviewSubmission, submissionHistory, hasDuplicateDriveFile } from '@/lib/creator-space-submissions'
import { stageCreatorSpaceMedia, registerCreatorSpaceContent, getCreatorSpaceMediaStatus } from '@/lib/creator-space-content-import'
import type { CreatorSpaceMediaSnapshot } from '@/lib/creator-space-types'

describe('copied mixed-media carousel lifecycle', () => {
  it('binds ordered receipts, rejects replay/duplicates, preserves versions and registers all slides once', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'owner', creatorId: 'creator', username: 'creator', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'product', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.test', picName: 'PIC' })
    await db.insert(teamMembers).values({ id: 'pic', name: 'PIC', type: 'human', status: 'active' })
    const makeSnapshot = async (suffix: string): Promise<CreatorSpaceMediaSnapshot> => {
      const sourceUrl = `https://drive.google.com/drive/folders/FOLDER_${suffix}`
      const media: CreatorSpaceMediaSnapshot['media'] = [
        { sourceFileId: `VIDEO_${suffix}`, name: '01-demo.mp4', key: `staging/op-${suffix}/video.mp4`, kind: 'video', mime: 'video/mp4', extension: 'mp4', size: 100 },
        { sourceFileId: `PHOTO_${suffix}`, name: '02-detail.jpg', key: `staging/op-${suffix}/photo.jpg`, kind: 'photo', mime: 'image/jpeg', extension: 'jpg', size: 100 },
      ]
      for (const item of media) await db.insert(stagedMediaUploads).values({ key: item.key, ownerId: 'creator:owner', status: 'ready', metadata: { purpose: 'creator-space-snapshot', sourceUrl, ...item } })
      return { format: 'creator-space-media-v1', sourceUrl, media }
    }
    const first = await makeSnapshot('FIRST001')
    const row = await createSubmission(db, 'owner', { brand: 'Brand', driveUrl: first.sourceUrl, mediaSnapshot: first })
    const history = await submissionHistory(db, row.id, 'owner')
    expect(history.revisions[0].mediaSnapshot).toEqual(first)
    expect((await db.select().from(stagedMediaUploads))[0].operationId).toBe(history.revisions[0].id)
    expect(await hasDuplicateDriveFile(db, `https://drive.google.com/file/d/${first.media[0].sourceFileId}/view`)).toBe(true)
    await expect(createSubmission(db, 'owner', { brand: 'Brand', driveUrl: first.sourceUrl, mediaSnapshot: first })).rejects.toThrow()
    await expect(createSubmission(db, 'owner', { brand: 'Brand', driveUrl: 'https://drive.google.com/drive/folders/NO_SNAPSHOT' })).rejects.toThrow(/snapshot/)
    await reviewSubmission(db, row.id, { expectedRevision: 1, decision: 'rejected', reason: 'Revisi', reviewerId: null, reviewerName: 'Staff' })
    const second = await makeSnapshot('SECOND01')
    await reviseSubmission(db, row.id, 'owner', { expectedRevision: 2, driveUrl: second.sourceUrl, mediaSnapshot: second })
    const versions = (await submissionHistory(db, row.id, 'owner')).revisions
    expect(versions).toHaveLength(2)
    expect(versions[0].mediaSnapshot).toEqual(first)
    expect(versions[1].mediaSnapshot).toEqual(second)
    await reviewSubmission(db, row.id, { expectedRevision: 3, decision: 'approved', reason: '', reviewerId: null, reviewerName: 'Staff' })
    const download = vi.fn(), upload = vi.fn()
    const copied = new Set<string>()
    const identity = async (key: string) => key.startsWith('staging/') || copied.has(key) ? { etag: 'synthetic', size: 100, contentType: key.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg' } : null
    const ready = await stageCreatorSpaceMedia(db, row.id, 4, { download, upload, identity, storageReady: () => true })
    expect(ready.status).toBe('ready')
    if (ready.status !== 'ready') throw new Error('not ready')
    expect(ready.media?.map(item => item.kind)).toEqual(['video', 'photo'])
    expect(download).not.toHaveBeenCalled(); expect(upload).not.toHaveBeenCalled()
    expect(await stageCreatorSpaceMedia(db, row.id, 4, { download, upload, identity, storageReady: () => true })).toEqual(ready)
    expect(await db.select().from(contents)).toHaveLength(0)
    const copy = vi.fn(async (_source: string, target: string) => { copied.add(target) })
    const input = { attemptId: ready.attemptId, expectedRevision: 4, productIds: ['product'], picMemberId: 'pic', creationMethod: 're_edit_asset' }
    await db.update(creatorSpaceSubmissionRevisions).set({ mediaSnapshot: { ...second, media: second.media.map((item, index) => index === 0 ? { ...item, name: '01-changed.mp4' } : item) } }).where(eq(creatorSpaceSubmissionRevisions.id, versions[1].id))
    await expect(registerCreatorSpaceContent(db, row.id, input, { copy, identity })).rejects.toThrow(/Snapshot versi/)
    expect(copy).not.toHaveBeenCalled()
    await db.update(creatorSpaceSubmissionRevisions).set({ mediaSnapshot: second }).where(eq(creatorSpaceSubmissionRevisions.id, versions[1].id))
    const registered = await registerCreatorSpaceContent(db, row.id, input, { copy, identity })
    expect(copy.mock.calls.map(call => call[0])).toEqual(second.media.map(item => item.key))
    const [content] = await db.select().from(contents).where(eq(contents.id, registered.contentId))
    expect(content.jenis).toBe('carousel'); expect(content.filename).toMatch(/\.mp4$/)
    const slides = await db.select().from(contentSlides).where(eq(contentSlides.contentId, content.id)).orderBy(asc(contentSlides.position))
    expect(slides).toMatchObject([{ position: 2, filename: expect.stringMatching(/\.jpg$/) }])
    expect(await registerCreatorSpaceContent(db, row.id, input)).toMatchObject({ contentId: content.id, alreadyRegistered: true })
    expect(copy).toHaveBeenCalledTimes(2)
    expect(await getCreatorSpaceMediaStatus(db, row.id, 4)).toEqual({ status: 'completed', contentId: content.id })
    expect((await db.select().from(creatorSpaceSubmissionRevisions).where(eq(creatorSpaceSubmissionRevisions.id, versions[0].id)))[0].mediaSnapshot).toEqual(first)
  })
})
