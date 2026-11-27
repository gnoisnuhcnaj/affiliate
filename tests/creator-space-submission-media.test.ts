import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prepareDriveFolderSnapshot } from '@/lib/creator-space-submission-media'
const mocks = vi.hoisted(() => ({ list: vi.fn(), download: vi.fn(), upload: vi.fn(), head: vi.fn(), configured: vi.fn(), cleanup: vi.fn(), insert: vi.fn(), update: vi.fn(), uncertain: vi.fn(), duplicate: vi.fn(), writes: [] as unknown[] }))
vi.mock('@/lib/creator-space-submissions', () => ({ hasDuplicateDriveFile: mocks.duplicate, DuplicateDriveFileError: class DuplicateDriveFileError extends Error {} }))
vi.mock('@/lib/drive-folder-list', () => ({ listDriveFolder: mocks.list }))
vi.mock('@/lib/drive-media-import', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/drive-media-import')>(), downloadDriveMedia: mocks.download }))
vi.mock('@/lib/r2', () => ({ objectStorageConfigured: mocks.configured, uploadImportedMedia: mocks.upload, mediaObjectIdentity: mocks.head }))
const source = 'https://drive.google.com/drive/folders/FOLDER_ID_001'
const files = [{ id: 'PHOTO_ID_001', name: '01-cover.jpg', mimeType: 'image/jpeg', size: '128' }, { id: 'VIDEO_ID_002', name: '02-demo.mp4', mimeType: 'video/mp4', size: '256' }]
function dbMock() {
  const insert = () => ({ values: async (value: unknown) => { mocks.writes.push(value); return [] } })
  const update = () => ({ set: (value: unknown) => ({ where: async () => { mocks.writes.push(value); return [] } }) })
  const select = () => ({ from: () => ({ where: () => ({ limit: mocks.uncertain }) }) })
  const db = { insert, update, select, execute: async () => [], transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(db) }
  return db as unknown as Parameters<typeof prepareDriveFolderSnapshot>[0]
}
beforeEach(() => {
  vi.resetAllMocks(); mocks.writes.length = 0
  mocks.configured.mockReturnValue(true)
  mocks.uncertain.mockResolvedValue([])
  mocks.duplicate.mockResolvedValue(false)
  mocks.list.mockResolvedValue(files)
  mocks.download.mockResolvedValueOnce({ filename: '/synthetic/photo', kind: 'photo', mime: 'image/jpeg', extension: 'jpg', size: 128, cleanup: mocks.cleanup }).mockResolvedValueOnce({ filename: '/synthetic/video', kind: 'video', mime: 'video/mp4', extension: 'mp4', size: 256, cleanup: mocks.cleanup })
  mocks.head.mockResolvedValueOnce({ size: 128, contentType: 'image/jpeg', etag: 'photo' }).mockResolvedValueOnce({ size: 256, contentType: 'video/mp4', etag: 'video' })
})
afterEach(() => vi.clearAllMocks())
describe('Creator carousel copied snapshot', () => {
  it('copies every media in order and returns only HEAD-confirmed staging receipts', async () => {
    const result = await prepareDriveFolderSnapshot(dbMock(), 'owner', source)
    expect(result).toMatchObject({ format: 'creator-space-media-v1', sourceUrl: source, media: [{ sourceFileId: 'PHOTO_ID_001', kind: 'photo', size: 128 }, { sourceFileId: 'VIDEO_ID_002', kind: 'video', size: 256 }] })
    expect(mocks.writes[0]).toMatchObject({ status: 'preparing', metadata: { purpose: 'creator-space-snapshot-operation' } })
    expect(mocks.writes[1]).toMatchObject({ ownerId: 'creator:owner', status: 'uploading', metadata: { purpose: 'creator-space-snapshot', sourceFileId: 'PHOTO_ID_001' } })
    expect(mocks.writes[2]).toMatchObject({ status: 'ready' })
    expect(mocks.list).toHaveBeenCalledTimes(2)
    expect(mocks.cleanup).toHaveBeenCalledTimes(2)
  })
  it('fails closed before network when storage is not configured', async () => {
    mocks.configured.mockReturnValue(false)
    await expect(prepareDriveFolderSnapshot(dbMock(), 'owner', source)).rejects.toThrow(/Snapshot media/)
    expect(mocks.list).not.toHaveBeenCalled()
  })
  it('checks every contained Drive ID for duplicates before downloading', async () => {
    mocks.duplicate.mockResolvedValue(true)
    await expect(prepareDriveFolderSnapshot(dbMock(), 'owner', source, undefined, 'editing')).rejects.toThrow()
    expect(mocks.duplicate).toHaveBeenCalledWith(expect.anything(), source, 'editing', ['PHOTO_ID_001', 'VIDEO_ID_002'])
    expect(mocks.download).not.toHaveBeenCalled()
  })
  it('blocks a new attempt while a prior folder upload is still active or uncertain', async () => {
    mocks.uncertain.mockResolvedValue([{ key: 'prior' }])
    await expect(prepareDriveFolderSnapshot(dbMock(), 'owner', source)).rejects.toThrow(/sebelumnya masih berjalan atau belum pasti/)
    expect(mocks.list).not.toHaveBeenCalled()
    expect(mocks.download).not.toHaveBeenCalled()
  })
  it('marks upload uncertainty without returning a partial snapshot or deleting media', async () => {
    mocks.upload.mockRejectedValue(new Error('timeout'))
    await expect(prepareDriveFolderSnapshot(dbMock(), 'owner', source)).rejects.toThrow(/belum pasti/)
    expect(mocks.writes).toContainEqual(expect.objectContaining({ status: 'unknown' }))
    expect(mocks.download).toHaveBeenCalledTimes(1)
    expect(mocks.cleanup).toHaveBeenCalledOnce()
  })
  it('rejects source size changes and folder changes during download', async () => {
    mocks.list.mockResolvedValueOnce([{ ...files[0], size: '999' }, files[1]])
    await expect(prepareDriveFolderSnapshot(dbMock(), 'owner', source)).rejects.toThrow(/berubah/)
    expect(mocks.upload).not.toHaveBeenCalled()
  })
  it('does not let temporary-file cleanup failure invalidate a copied snapshot', async () => {
    mocks.cleanup.mockRejectedValue(new Error('temp cleanup failed'))
    await expect(prepareDriveFolderSnapshot(dbMock(), 'owner', source)).resolves.toMatchObject({ format: 'creator-space-media-v1' })
  })
  it('does not persist a snapshot if the folder manifest changes after copying', async () => {
    mocks.list.mockResolvedValueOnce(files).mockResolvedValueOnce([files[0], { ...files[1], name: '02-replaced.mp4' }])
    await expect(prepareDriveFolderSnapshot(dbMock(), 'owner', source)).rejects.toThrow(/Isi folder berubah/)
  })
})
