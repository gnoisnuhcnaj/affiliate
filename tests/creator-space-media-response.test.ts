import { beforeEach, describe, expect, it, vi } from 'vitest'
import { creatorSpaceHistoryResponse, creatorSpaceMediaResponse } from '@/lib/creator-space-media-response'
import { GET as ownerMedia } from '@/app/api/creator-space/submissions/[id]/media/[revisionId]/[slot]/route'
import { GET as staffMedia } from '@/app/api/creator-space/review/[id]/media/[revisionId]/[slot]/route'
const mocks = vi.hoisted(() => ({ history: vi.fn(), photo: vi.fn(), video: vi.fn(), owner: vi.fn(), staff: vi.fn() }))
vi.mock('@/lib/creator-space-submissions', () => ({ submissionHistory: mocks.history }))
vi.mock('@/lib/r2', () => ({ getPhoto: mocks.photo, getVideoStream: mocks.video }))
vi.mock('@/db', () => ({ getDbOrThrow: async () => ({}) }))
vi.mock('@/lib/creator-portal-auth', () => ({ requireCreatorPortal: mocks.owner }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.staff }))
const history = { revisions: [{ id: 'revision', sequence: 1, mediaSnapshot: { media: [{ name: '01-cover.jpg', kind: 'photo' as const, key: 'private-key.jpg' }, { name: '02-demo.mp4', kind: 'video' as const, key: 'private-key.mp4' }] } }] }
const context = { params: Promise.resolve({ id: 'submission', revisionId: 'revision', slot: '1' }) }
beforeEach(() => {
  vi.resetAllMocks(); mocks.history.mockResolvedValue(history)
  mocks.owner.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner' } })
  mocks.staff.mockResolvedValue({ ok: true })
  mocks.photo.mockResolvedValue({ bytes: new Uint8Array([1, 2, 3]), contentType: 'image/jpeg' })
})
describe('private Creator Space snapshot media', () => {
  it('hides snapshot keys and gives revision-specific authorized preview URLs', () => {
    const value = creatorSpaceHistoryResponse(history, 'submission', 'creator')
    expect(JSON.stringify(value)).not.toContain('private-key')
    expect(value.revisions[0].media?.[1]).toEqual({ name: '02-demo.mp4', kind: 'video', url: '/api/creator-space/submissions/submission/media/revision/2' })
  })
  it('marks only slides changed relative to the previous version', () => {
    const item = (id: string) => ({ name: 'Slide', kind: 'photo' as const, sourceFileId: id })
    const value = creatorSpaceHistoryResponse({ revisions: [{ id: 'r1', mediaSnapshot: { media: [item('FILE_ONE001'), item('FILE_TWO002')] } }, { id: 'r2', mediaSnapshot: { media: [item('FILE_ONE001'), item('REVISED002')] } }] }, 's', 'creator')
    expect(value.revisions[1].media?.map(media => media.changed)).toEqual([false, true])
  })
  it('uses Google Drive iframe URLs for Creator Space source previews, not stored media', () => {
    const value = creatorSpaceHistoryResponse({ revisions: [{ id: 'r', mediaSnapshot: { media: [{ name: 'Slide 1', kind: 'video' as const, sourceFileId: 'FILE_ONE001' }] } }] }, 's', 'creator')
    expect(value.revisions[0].media?.[0]).toEqual({ name: 'Slide 1', kind: 'video', url: 'https://drive.google.com/file/d/FILE_ONE001/preview', sourceUrl: 'https://drive.google.com/file/d/FILE_ONE001/view' })
  })
  it('scopes portal preview to its owner and prevents shared response caching', async () => {
    const response = await ownerMedia(new Request('https://example.test/media'), context)
    expect(response.status).toBe(200)
    expect(mocks.history).toHaveBeenCalledWith({}, 'submission', 'owner')
    expect(mocks.photo).toHaveBeenCalledWith('private-key.jpg')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })
  it('checks staff View permission and never allows unauthenticated storage reads', async () => {
    mocks.staff.mockResolvedValue({ ok: false, response: Response.json({}, { status: 403 }) })
    expect((await staffMedia(new Request('https://example.test/media'), context)).status).toBe(403)
    expect(mocks.staff).toHaveBeenCalledWith('/creator-space', 'view')
    expect(mocks.photo).not.toHaveBeenCalled()
    mocks.owner.mockResolvedValue({ ok: false, response: Response.json({}, { status: 401 }) })
    expect((await ownerMedia(new Request('https://example.test/media'), context)).status).toBe(401)
  })
  it('passes video Range through after resolving its exact stored revision slot', async () => {
    mocks.video.mockResolvedValue({ body: new ReadableStream({ start(controller) { controller.close() } }), contentType: 'video/mp4', contentLength: 64, contentRange: 'bytes 0-63/1024' })
    const response = await creatorSpaceMediaResponse({} as Parameters<typeof creatorSpaceMediaResponse>[0], new Request('https://example.test/media', { headers: { Range: 'bytes=0-63' } }), 'submission', 'revision', '2', 'owner')
    expect(response.status).toBe(206)
    expect(mocks.video).toHaveBeenCalledWith('private-key.mp4', 'bytes=0-63')
    expect(response.headers.get('content-range')).toBe('bytes 0-63/1024')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })
  it('rejects nonexistent revisions/slots and ownership failures without accessing storage', async () => {
    const db = {} as Parameters<typeof creatorSpaceMediaResponse>[0]
    expect((await creatorSpaceMediaResponse(db, new Request('https://example.test'), 's', 'other', '1')).status).toBe(404)
    expect((await creatorSpaceMediaResponse(db, new Request('https://example.test'), 's', 'revision', '../key')).status).toBe(404)
    mocks.history.mockRejectedValue(new Error('not owner'))
    expect((await creatorSpaceMediaResponse(db, new Request('https://example.test'), 's', 'revision', '1', 'other')).status).toBe(404)
    expect(mocks.photo).not.toHaveBeenCalled()
  })
})
