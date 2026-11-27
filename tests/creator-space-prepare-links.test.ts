import { beforeEach, describe, expect, it, vi } from 'vitest'
import { prepareDriveLinksSnapshot } from '@/lib/creator-space-prepare-links'
const mocks = vi.hoisted(() => ({ probe: vi.fn(), download: vi.fn(), upload: vi.fn(), duplicate: vi.fn() }))
vi.mock('@/lib/drive-media-import', async original => ({ ...await original<typeof import('@/lib/drive-media-import')>(), validateDriveSubmission: mocks.probe, downloadDriveMedia: mocks.download }))
vi.mock('@/lib/r2', () => ({ uploadImportedMedia: mocks.upload, objectStorageConfigured: () => false }))
vi.mock('@/lib/creator-space-submissions', () => ({ hasDuplicateDriveFile: mocks.duplicate, DuplicateDriveFileError: class DuplicateDriveFileError extends Error {} }))
vi.mock('@/lib/creator-drive-limits', () => ({ reserveCreatorDriveChecks: async () => true }))
const links = ['https://drive.google.com/file/d/FILE_ONE001/view', 'https://drive.google.com/file/d/FILE_TWO002/view']
beforeEach(() => {
  vi.resetAllMocks(); mocks.duplicate.mockResolvedValue(false)
  mocks.probe.mockResolvedValueOnce({ kind: 'photo', mime: 'image/jpeg', size: 100 }).mockResolvedValueOnce({ kind: 'video', mime: 'video/mp4', size: 200 })
})
describe('source-only Creator submissions', () => {
  it('saves ordered sources without full download, storage configuration or storage writes', async () => {
    const db = {} as Parameters<typeof prepareDriveLinksSnapshot>[0]
    const snapshot = await prepareDriveLinksSnapshot(db, 'owner', links, 'carousel')
    expect(snapshot.format).toBe('creator-space-links-v1')
    expect(snapshot.media.map(item => item.sourceFileId)).toEqual(['FILE_ONE001', 'FILE_TWO002'])
    expect(snapshot.media.every(item => item.key === '')).toBe(true)
    expect(mocks.download).not.toHaveBeenCalled(); expect(mocks.upload).not.toHaveBeenCalled()
  })
  it('automatically accepts one video as Reel without a manually selected format', async () => {
    mocks.probe.mockReset().mockResolvedValue({ kind: 'video', mime: 'video/mp4', size: 200 })
    const snapshot = await prepareDriveLinksSnapshot({} as Parameters<typeof prepareDriveLinksSnapshot>[0], 'owner', [links[0]], 'auto')
    expect(snapshot.media[0].kind).toBe('video')
    expect(mocks.download).not.toHaveBeenCalled(); expect(mocks.upload).not.toHaveBeenCalled()
  })
  it('rejects mismatched media using only the bounded probe', async () => {
    mocks.probe.mockReset().mockResolvedValue({ kind: 'video', mime: 'video/mp4', size: 200 })
    await expect(prepareDriveLinksSnapshot({} as Parameters<typeof prepareDriveLinksSnapshot>[0], 'owner', [links[0]], 'single_photo')).rejects.toThrow(/Single Photo/)
    expect(mocks.download).not.toHaveBeenCalled(); expect(mocks.upload).not.toHaveBeenCalled()
  })
})
