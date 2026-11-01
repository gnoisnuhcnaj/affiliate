import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ gate: vi.fn(), db: vi.fn(), dispatch: vi.fn(), calendar: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.gate }))
vi.mock('@/lib/provider-dispatch', () => ({ dispatchQueueMain: mocks.dispatch, reconcileProviders: vi.fn() }))
vi.mock('@/lib/publication-calendar', () => ({ getPublicationCalendar: mocks.calendar }))
import { POST } from '@/app/api/auto-schedule/auto-post/route'
import { GET } from '@/app/api/auto-schedule/calendar/route'
import { POST as legacyApprove } from '@/app/api/auto-schedule/approve/route'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.gate.mockResolvedValue({ ok: true })
  mocks.db.mockResolvedValue({ fake: 'db' })
  mocks.dispatch.mockResolvedValue({ ok: true, stage: 'progress' })
  mocks.calendar.mockResolvedValue({ account: { id: 'a', platform: 'threads', username: 'brand' }, entries: [] })
})
const post = (body: Record<string, unknown>) => new Request('http://localhost/api/auto-schedule/auto-post', { method: 'POST', body: JSON.stringify(body) })
describe('Auto Post schedule route contracts', () => {
  it.each([undefined, 'not-a-date', '2020-01-01T00:00:00Z', '2099-02-30T00:00:00Z', '2099-11-03T19:30:00'])('rejects invalid or absent schedule %s before database/provider access', async scheduledAt => {
    expect((await POST(post({ queueId: 'queue', scheduledAt }))).status).toBe(400)
    expect(mocks.db).not.toHaveBeenCalled()
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })
  it('normalizes WIB and forwards the requested instant and revision', async () => {
    expect((await POST(post({ queueId: 'queue', expectedRevision: 3, scheduledAt: '2099-11-03T19:30:00+07:00' }))).status).toBe(202)
    expect(mocks.gate).toHaveBeenCalledWith('/content', 'edit')
    expect(mocks.dispatch).toHaveBeenCalledWith({ fake: 'db' }, 'queue', 3, '2099-11-03T12:30:00.000Z')
  })
  it('preserves uncertain provider outcomes as 202', async () => {
    mocks.dispatch.mockResolvedValue({ ok: false, stage: 'unknown' })
    const response = await POST(post({ queueId: 'queue', scheduledAt: '2099-11-03T12:30:00Z' }))
    expect(response.status).toBe(202)
    expect(await response.json()).toMatchObject({ stage: 'unknown' })
  })
  it('does not expose calendars or dispatch to a denied principal', async () => {
    mocks.gate.mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) })
    expect((await GET(new Request('http://localhost/api/auto-schedule/calendar?queueId=queue&month=2099-11'))).status).toBe(403)
    expect((await POST(post({ queueId: 'queue', scheduledAt: '2099-11-03T12:30:00Z' }))).status).toBe(403)
    expect(mocks.db).not.toHaveBeenCalled()
  })
  it('reads only the supplied queue/month after a fresh view gate and disables caching', async () => {
    const response = await GET(new Request('http://localhost/api/auto-schedule/calendar?queueId=queue&month=2099-11'))
    expect(mocks.gate).toHaveBeenCalledWith('/content', 'view')
    expect(mocks.calendar).toHaveBeenCalledWith({ fake: 'db' }, 'queue', '2099-11')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })
  it('rejects invalid calendar bounds and unknown queue', async () => {
    expect((await GET(new Request('http://localhost/api/auto-schedule/calendar?queueId=queue&month=2099-13'))).status).toBe(400)
    expect(mocks.db).not.toHaveBeenCalled()
    mocks.calendar.mockResolvedValue(null)
    expect((await GET(new Request('http://localhost/api/auto-schedule/calendar?queueId=unknown&month=2099-11'))).status).toBe(404)
  })
  it('blocks legacy batch dispatch instead of falling back to publish now', async () => {
    expect((await legacyApprove(post({ ids: ['queue'] }))).status).toBe(400)
    expect(mocks.db).not.toHaveBeenCalled()
    expect(mocks.dispatch).not.toHaveBeenCalled()
  })
})
