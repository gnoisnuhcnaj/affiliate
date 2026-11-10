import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/creator-space/submissions/route'
import { PATCH } from '@/app/api/creator-space/submissions/[id]/route'
const mocks = vi.hoisted(() => ({ auth: vi.fn(), prepare: vi.fn(), create: vi.fn(), revise: vi.fn(), history: vi.fn(), duplicate: vi.fn(), probe: vi.fn() }))
vi.mock('@/lib/creator-portal-auth', () => ({ requireCreatorPortal: mocks.auth, checkCreatorPortalOrigin: () => null }))
vi.mock('@/lib/creator-space-submission-media', async original => ({ ...await original<typeof import('@/lib/creator-space-submission-media')>(), prepareDriveFolderSnapshot: mocks.prepare }))
vi.mock('@/lib/creator-space-submissions', () => ({ createSubmission: mocks.create, reviseSubmission: mocks.revise, submissionHistory: mocks.history, hasDuplicateDriveFile: mocks.duplicate, listSubmissions: vi.fn(), DuplicateDriveFileError: class DuplicateDriveFileError extends Error {}, DRIVE_FILE_DUPLICATE_MESSAGE: 'Duplikat' }))
vi.mock('@/lib/drive-media-import', async original => ({ ...await original<typeof import('@/lib/drive-media-import')>(), validateDriveSubmission: mocks.probe }))
const folder = 'https://drive.google.com/drive/folders/FOLDER_ID_001'
const snapshot = { format: 'creator-space-media-v1', sourceUrl: folder, media: [{ name: '01-photo.jpg', kind: 'photo', key: 'internal' }, { name: '02-demo.mp4', kind: 'video', key: 'internal2' }] }
const context = { params: Promise.resolve({ id: 'submission' }) }
const request = () => new Request('https://example.test/api/creator-space/submissions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ driveUrl: folder, brand: 'Brand', expectedRevision: 1 }) })
beforeEach(() => { vi.resetAllMocks(); mocks.auth.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner' } }); mocks.prepare.mockResolvedValue(snapshot); mocks.create.mockResolvedValue({ id: 'new' }); mocks.history.mockResolvedValue({ submission: { status: 'rejected', revision: 1 }, revisions: [] }); mocks.duplicate.mockResolvedValue(false) })
describe('folder submission snapshot routes', () => {
  it('persists the server-prepared snapshot only after full preparation', async () => {
    const response = await POST(request())
    expect(response.status).toBe(201)
    expect(mocks.create).toHaveBeenCalledWith({}, 'owner', expect.objectContaining({ driveUrl: folder, mediaSnapshot: snapshot }))
    expect(mocks.probe).not.toHaveBeenCalled()
  })
  it('checks revision ownership and stale state before expensive folder writes', async () => {
    mocks.history.mockResolvedValue({ submission: { status: 'approved', revision: 1 } })
    expect((await PATCH(request(), context)).status).toBe(409)
    expect(mocks.prepare).not.toHaveBeenCalled()
    expect(mocks.revise).not.toHaveBeenCalled()
  })
  it('rejects another owner before snapshot writes without leaking details', async () => {
    mocks.history.mockRejectedValue(new Error('not owner'))
    expect((await PATCH(request(), context)).status).toBe(404)
    expect(mocks.prepare).not.toHaveBeenCalled()
  })
  it('passes current submission exclusion into preparation and snapshot into latest revision update', async () => {
    expect((await PATCH(request(), context)).status).toBe(200)
    expect(mocks.prepare).toHaveBeenCalledWith({}, 'owner', folder, expect.any(AbortSignal), 'submission')
    expect(mocks.revise).toHaveBeenCalledWith({}, 'submission', 'owner', expect.objectContaining({ mediaSnapshot: snapshot, expectedRevision: 1 }))
  })
  it('rejects unauthenticated folder requests before any snapshot preparation', async () => {
    mocks.auth.mockResolvedValue({ ok: false, response: Response.json({}, { status: 401 }) })
    expect((await POST(request())).status).toBe(401)
    expect(mocks.prepare).not.toHaveBeenCalled()
  })
})
