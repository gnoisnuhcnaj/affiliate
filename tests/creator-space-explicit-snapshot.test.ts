import { asc, eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { contentSlides, contents, creatorPortalProfiles, creatorSpaceSubmissionRevisions, creators, products, stagedMediaUploads, teamMembers } from '@/db/schema'
import { registerCreatorSpaceContent, stageCreatorSpaceMedia } from '@/lib/creator-space-content-import'
import { createSubmission, hasDuplicateDriveFile, listSubmissions, reviewSubmission, reviseSubmission, submissionHistory } from '@/lib/creator-space-submissions'
import { parseCreatorSpaceMediaSnapshot, type CreatorSpaceMediaItem, type CreatorSpaceMediaSnapshot } from '@/lib/creator-space-types'

function fileUrl(id: string) { return `https://drive.google.com/file/d/${id}/view` }

function mediaItem(sourceFileId: string, name: string, key: string, kind: 'photo' | 'video'): CreatorSpaceMediaItem {
  return kind === 'photo'
    ? { sourceFileId, name, key, kind, mime: 'image/jpeg', extension: 'jpg', size: 100 }
    : { sourceFileId, name, key, kind, mime: 'video/mp4', extension: 'mp4', size: 100 }
}

async function setupDb() {
  const db = await createTestDb()
  await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
  await db.insert(creatorPortalProfiles).values({ id: 'owner', creatorId: 'creator', username: 'creator', passwordHash: 'synthetic' })
  await db.insert(products).values({ id: 'product', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.test', picName: 'PIC' })
  await db.insert(teamMembers).values({ id: 'pic', name: 'PIC', type: 'human', status: 'active' })
  return db
}

describe('Creator explicit Drive media snapshots', () => {
  it('revises only the changed slide while retaining old version and rejects identical sources', async () => {
    const db = await setupDb()
    const sourceUrl = fileUrl('PARTIAL_FILE_001')
    const first: CreatorSpaceMediaSnapshot = { format: 'creator-space-links-v1', sourceUrl, media: [mediaItem('PARTIAL_FILE_001', 'Slide 1', '', 'photo'), mediaItem('PARTIAL_FILE_002', 'Slide 2', '', 'video'), mediaItem('PARTIAL_FILE_003', 'Slide 3', '', 'photo')] }
    const row = await createSubmission(db, 'owner', { brand: 'Brand', driveUrl: sourceUrl, mediaSnapshot: first })
    await reviewSubmission(db, row.id, { expectedRevision: 1, decision: 'rejected', reason: 'Perbaiki Slide 2', reviewerId: null, reviewerName: 'Staff' })
    await expect(reviseSubmission(db, row.id, 'owner', { expectedRevision: 2, driveUrl: sourceUrl, mediaSnapshot: first })).rejects.toThrow(/minimal satu link/)
    const next = { ...first, media: first.media.map((item, index) => index === 1 ? { ...item, sourceFileId: 'PARTIAL_REVISED_002' } : item) }
    await reviseSubmission(db, row.id, 'owner', { expectedRevision: 2, driveUrl: sourceUrl, mediaSnapshot: next })
    const history = await submissionHistory(db, row.id, 'owner')
    expect(history.revisions).toHaveLength(2)
    expect(history.revisions[0].mediaSnapshot).toEqual(first)
    expect(history.revisions[1].mediaSnapshot).toEqual(next)
    expect(await db.select().from(stagedMediaUploads)).toHaveLength(0)
  })
  it('persists only Drive links at submit and transfers all slides only when Library staging starts', async () => {
    const db = await setupDb()
    const sourceUrl = fileUrl('SOURCE_ONLY_001')
    const media = [mediaItem('SOURCE_ONLY_001', 'Slide 1', '', 'photo'), mediaItem('SOURCE_ONLY_002', 'Slide 2', '', 'video')]
    const snapshot: CreatorSpaceMediaSnapshot = { format: 'creator-space-links-v1', sourceUrl, media }
    const submission = await createSubmission(db, 'owner', { brand: 'Brand', driveUrl: sourceUrl, mediaSnapshot: snapshot })
    expect(await db.select().from(stagedMediaUploads)).toHaveLength(0)
    await reviewSubmission(db, submission.id, { expectedRevision: 1, decision: 'approved', reason: '', reviewerId: null, reviewerName: 'Staff' })
    const download = vi.fn(async (url: string) => ({ filename: '/fake', size: 100, mime: url.includes('002') ? 'video/mp4' : 'image/jpeg', extension: url.includes('002') ? 'mp4' : 'jpg', kind: url.includes('002') ? 'video' as const : 'photo' as const, cleanup: async () => {} }))
    const upload = vi.fn(async () => {})
    const copied = new Set<string>()
    const identity = async (key: string) => key.startsWith('staging/') || copied.has(key) ? { etag: 'fake', size: 100, contentType: key.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg' } : null
    const ready = await stageCreatorSpaceMedia(db, submission.id, 2, { download, upload, identity, storageReady: () => true })
    expect(ready.status).toBe('ready')
    expect(download).toHaveBeenCalledTimes(2); expect(upload).toHaveBeenCalledTimes(2)
    if (ready.status !== 'ready') throw new Error('not ready')
    const registered = await registerCreatorSpaceContent(db, submission.id, { attemptId: ready.attemptId, expectedRevision: 2, productIds: ['product'], picMemberId: 'pic', creationMethod: 're_edit_asset' }, { identity, copy: async (_source, target) => { copied.add(target) } })
    expect((await db.select().from(contents).where(eq(contents.id, registered.contentId)))[0].jenis).toBe('carousel')
    expect(download).toHaveBeenCalledTimes(2)
  })
  it('accepts free names in v2 while retaining ordered-name requirements for v1', () => {
    const v2: CreatorSpaceMediaSnapshot = {
      format: 'creator-space-media-v2',
      sourceUrl: fileUrl('EXPLICIT_FILE_001'),
      media: [mediaItem('EXPLICIT_FILE_001', 'My edited cover final.jpg', 'staging/explicit/cover.jpg', 'photo')],
    }
    const v1: CreatorSpaceMediaSnapshot = {
      format: 'creator-space-media-v1',
      sourceUrl: 'https://drive.google.com/drive/folders/FOLDER_ID_001',
      media: [
        mediaItem('LEGACY_FILE_001', '01-cover.jpg', 'staging/legacy/cover.jpg', 'photo'),
        mediaItem('LEGACY_FILE_002', '02-demo.mp4', 'staging/legacy/demo.mp4', 'video'),
      ],
    }
    expect(parseCreatorSpaceMediaSnapshot(v2)).toEqual(v2)
    expect(parseCreatorSpaceMediaSnapshot(v1)).toEqual(v1)
    expect(parseCreatorSpaceMediaSnapshot({ ...v1, media: v1.media.map(item => ({ ...item, name: `free-${item.name}` })) })).toBeNull()
    expect(parseCreatorSpaceMediaSnapshot({ ...v2, media: [{ ...v2.media[0], sourceFileId: 'OTHER_FILE_001' }] })).toBeNull()
  })

  it.each([
    { label: 'single photo', media: [mediaItem('PHOTO_FILE_001', 'retouched cover final.jpg', 'staging/photo/cover.jpg', 'photo')], expectedJenis: 'single_photo', expectedFormat: 'single_photo' },
    { label: 'reel', media: [mediaItem('VIDEO_FILE_001', 'creator-final-cut.mp4', 'staging/reel/video.mp4', 'video')], expectedJenis: 'reel', expectedFormat: 'reel' },
    { label: 'mixed carousel', media: [mediaItem('CAROUSEL_FILE_01', 'cover selected.jpg', 'staging/carousel/cover.jpg', 'photo'), mediaItem('CAROUSEL_FILE_02', 'second take.mp4', 'staging/carousel/slide.mp4', 'video')], expectedJenis: 'carousel', expectedFormat: 'carousel' },
  ])('submits, stages, and registers v2 $label media', async ({ media, expectedJenis, expectedFormat }) => {
    const db = await setupDb()
    const sourceUrl = fileUrl(media[0].sourceFileId)
    const snapshot: CreatorSpaceMediaSnapshot = { format: 'creator-space-media-v2', sourceUrl, media }
    for (const item of media) await db.insert(stagedMediaUploads).values({ key: item.key, ownerId: 'creator:owner', status: 'ready', metadata: { purpose: 'creator-space-snapshot', sourceUrl, ...item } })

    const submission = await createSubmission(db, 'owner', { brand: 'Brand', driveUrl: sourceUrl, mediaSnapshot: snapshot })
    const listed = (await listSubmissions(db, { ownerId: 'owner' }))[0]
    expect(listed).toMatchObject({ mediaLinks: media.map(item => fileUrl(item.sourceFileId)), mediaFormat: expectedFormat })
    expect(await hasDuplicateDriveFile(db, fileUrl(media[0].sourceFileId))).toBe(true)
    expect(await hasDuplicateDriveFile(db, fileUrl(media.at(-1)!.sourceFileId))).toBe(true)

    await reviewSubmission(db, submission.id, { expectedRevision: 1, decision: 'approved', reason: '', reviewerId: null, reviewerName: 'Staff' })
    const copied = new Set<string>()
    const identity = async (key: string) => key.startsWith('staging/') || copied.has(key)
      ? { etag: 'synthetic-etag', size: 100, contentType: key.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg' }
      : null
    const ready = await stageCreatorSpaceMedia(db, submission.id, 2, { identity, storageReady: () => true })
    expect(ready.status).toBe('ready')
    if (ready.status !== 'ready') throw new Error('Snapshot media was not staged')
    expect(ready.media).toHaveLength(media.length)
    expect(ready.media?.map(item => item.name)).toEqual(media.map(item => item.name))

    const copy = async (_source: string, target: string) => { copied.add(target) }
    const registered = await registerCreatorSpaceContent(db, submission.id, {
      attemptId: ready.attemptId,
      expectedRevision: 2,
      productIds: ['product'],
      picMemberId: 'pic',
      creationMethod: 're_edit_asset',
    }, { identity, copy: async (_source, target) => { copied.add(target) } })
    const [content] = await db.select().from(contents).where(eq(contents.id, registered.contentId))
    expect(content.jenis).toBe(expectedJenis)
    expect(copied.size).toBe(media.length)
    expect(await db.select().from(contentSlides).where(eq(contentSlides.contentId, content.id)).orderBy(asc(contentSlides.position))).toHaveLength(media.length - 1)
  })
})
