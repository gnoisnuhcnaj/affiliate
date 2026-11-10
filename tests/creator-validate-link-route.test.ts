import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/creator-space/submissions/validate-link/route'
const mocks = vi.hoisted(() => ({ gate: vi.fn(), probe: vi.fn(), duplicate: vi.fn(), history: vi.fn(), limit: vi.fn() }))
vi.mock('@/lib/creator-portal-auth', () => ({ requireCreatorPortal: mocks.gate, checkCreatorPortalOrigin: () => null }))
vi.mock('@/lib/creator-space-submissions', () => ({ hasDuplicateDriveFile: mocks.duplicate, submissionHistory: mocks.history }))
vi.mock('@/lib/drive-media-import', async original => ({ ...await original<typeof import('@/lib/drive-media-import')>(), validateDriveSubmission: mocks.probe }))
vi.mock('@/lib/creator-drive-limits', async original => ({ ...await original<typeof import('@/lib/creator-drive-limits')>(), reserveCreatorDriveChecks: mocks.limit }))
const request = (format = 'single_photo', submissionId?: string) => new Request('https://example.test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://drive.google.com/file/d/FILE_ONE001/view', format, submissionId }) })
beforeEach(() => { vi.resetAllMocks(); mocks.limit.mockResolvedValue(true); mocks.gate.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner' } }); mocks.duplicate.mockResolvedValue(false); mocks.probe.mockResolvedValue({ kind: 'photo' }) })
describe('read-only inline media validation', () => {
  it('authenticates before probing and never returns a storage receipt', async () => {
    mocks.gate.mockResolvedValue({ ok: false, response: Response.json({}, { status: 401 }) })
    expect((await POST(request())).status).toBe(401); expect(mocks.probe).not.toHaveBeenCalled()
  })
  it('returns 429 before outbound probes when the Creator budget is exhausted', async () => {
    mocks.limit.mockResolvedValue(false)
    const response = await POST(request())
    expect(response.status).toBe(429); expect(response.headers.get('retry-after')).toBe('60')
    expect(mocks.probe).not.toHaveBeenCalled()
  })
  it('checks media kind against selected format and disables success caching', async () => {
    const good = await POST(request()); expect(await good.json()).toEqual({ ok: true, kind: 'photo' }); expect(good.headers.get('cache-control')).toBe('no-store')
    expect((await POST(request('reel'))).status).toBe(422)
    mocks.probe.mockResolvedValue({ kind: 'video' })
    const automatic = await POST(request('auto'))
    expect(automatic.status).toBe(200)
    expect(await automatic.json()).toEqual({ ok: true, kind: 'video' })
  })
  it('cannot exclude another Creator submission from duplicate checks', async () => {
    mocks.history.mockRejectedValue(new Error('not owner'))
    expect((await POST(request('carousel', 'other'))).status).toBe(404)
    expect(mocks.probe).not.toHaveBeenCalled()
  })
})
