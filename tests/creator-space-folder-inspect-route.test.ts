import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/creator-space/submissions/inspect/route'
const mocks = vi.hoisted(() => ({ auth: vi.fn(), origin: vi.fn(), list: vi.fn(), probe: vi.fn() }))
vi.mock('@/lib/creator-portal-auth', () => ({ requireCreatorPortal: mocks.auth, checkCreatorPortalOrigin: mocks.origin }))
vi.mock('@/lib/drive-folder-list', async original => ({ ...await original<typeof import('@/lib/drive-folder-list')>(), listDriveFolder: mocks.list }))
vi.mock('@/lib/drive-media-import', async original => ({ ...await original<typeof import('@/lib/drive-media-import')>(), validateDriveSubmission: mocks.probe }))
vi.mock('@/lib/creator-drive-limits', () => ({ reserveCreatorDriveChecks: async () => true }))
const request = () => new Request('https://example.test/api/creator-space/submissions/inspect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ driveUrl: 'https://drive.google.com/drive/folders/FOLDER_ID_001' }) })
beforeEach(() => { vi.resetAllMocks(); mocks.origin.mockReturnValue(null); mocks.auth.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner' } }); mocks.list.mockResolvedValue([{ id: 'PHOTO_ID_001', name: '01-cover.jpg' }, { id: 'VIDEO_ID_002', name: '02-demo.mp4' }]); mocks.probe.mockResolvedValueOnce({ kind: 'photo' }).mockResolvedValueOnce({ kind: 'video' }) })
describe('folder inspect route', () => {
  it('checks session before listing or probing public Drive', async () => {
    mocks.auth.mockResolvedValue({ ok: false, response: Response.json({}, { status: 401 }) })
    expect((await POST(request())).status).toBe(401)
    expect(mocks.list).not.toHaveBeenCalled()
    expect(mocks.probe).not.toHaveBeenCalled()
  })
  it('probes every ordered file and responds without storage writes or bucket keys', async () => {
    const response = await POST(request())
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.json()).toMatchObject({ media: [{ name: '01-cover.jpg', kind: 'photo' }, { name: '02-demo.mp4', kind: 'video' }] })
    expect(mocks.probe).toHaveBeenCalledTimes(2)
  })
})
