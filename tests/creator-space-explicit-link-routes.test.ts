import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/creator-space/submissions/route'
import { PATCH } from '@/app/api/creator-space/submissions/[id]/route'
const mocks = vi.hoisted(() => ({ auth: vi.fn(), prepare: vi.fn(), create: vi.fn(), revise: vi.fn(), history: vi.fn() }))
vi.mock('@/lib/creator-portal-auth', () => ({ requireCreatorPortal: mocks.auth, checkCreatorPortalOrigin: () => null }))
vi.mock('@/lib/creator-space-prepare-links', () => ({ prepareDriveLinksSnapshot: mocks.prepare }))
vi.mock('@/lib/creator-space-submissions', () => ({ createSubmission: mocks.create, reviseSubmission: mocks.revise, submissionHistory: mocks.history, hasDuplicateDriveFile: async () => false, listSubmissions: vi.fn(), DuplicateDriveFileError: class DuplicateDriveFileError extends Error {}, DRIVE_FILE_DUPLICATE_MESSAGE: 'Duplikat' }))
const links = ['https://drive.google.com/file/d/FILE_ONE001/view', 'https://drive.google.com/file/d/FILE_TWO002/view']
const request = (mediaLinks: unknown = links, mediaFormat = 'carousel') => new Request('https://example.test/api/creator-space/submissions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ brand: 'Brand', mediaLinks, mediaFormat, expectedRevision: 1, mode: 'edit' }) })
const context = { params: Promise.resolve({ id: 'submission' }) }
beforeEach(() => { vi.resetAllMocks(); mocks.auth.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner' } }); mocks.create.mockResolvedValue({ id: 'new' }); mocks.prepare.mockResolvedValue({ format: 'creator-space-media-v2', sourceUrl: links[0], media: [] }); mocks.history.mockResolvedValue({ submission: { status: 'need_review', revision: 1 } }) })
describe('explicit link submission routes', () => {
  it('passes ordered links and format into server preparation without folder API', async () => {
    expect((await POST(request())).status).toBe(201)
    expect(mocks.prepare).toHaveBeenCalledWith({}, 'owner', links, 'carousel', expect.any(AbortSignal))
    expect(mocks.create).toHaveBeenCalledWith({}, 'owner', expect.objectContaining({ driveUrl: links[0], mediaSnapshot: expect.objectContaining({ format: 'creator-space-media-v2' }) }))
  })
  it('checks ownership before preparing latest-version replacement', async () => {
    expect((await PATCH(request(), context)).status).toBe(200)
    expect(mocks.history).toHaveBeenCalledWith({}, 'submission', 'owner')
    expect(mocks.prepare).toHaveBeenCalledWith({}, 'owner', links, 'carousel', expect.any(AbortSignal), 'submission')
  })
  it('rejects malformed, duplicate and incomplete slides before network/storage', async () => {
    expect((await POST(request([links[0]], 'carousel'))).status).toBe(400)
    expect((await POST(request([links[0], links[0]], 'carousel'))).status).toBe(400)
    expect((await POST(request([''], 'single_photo'))).status).toBe(400)
    expect(mocks.prepare).not.toHaveBeenCalled()
  })
})
