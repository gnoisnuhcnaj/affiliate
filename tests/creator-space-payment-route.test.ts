import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'
import { POST } from '@/app/api/freelance-review/[id]/payment/route'
const mocks = vi.hoisted(() => ({ role: vi.fn(), secret: vi.fn(), db: vi.fn(), pay: vi.fn() }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.role }))
vi.mock('@/lib/session-config', () => ({ sessionSecret: mocks.secret }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/creator-space-payment', () => ({ markCreatorSpacePaid: mocks.pay }))
const params = { params: Promise.resolve({ id: 'submission' }) }
const request = (body: unknown, origin = 'http://localhost') => new Request('http://localhost/api/freelance-review/submission/payment', { method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
beforeEach(() => {
  vi.clearAllMocks()
  mocks.role.mockResolvedValue({ ok: true, member: { id: 'editor' }, role: 'editor' })
  mocks.secret.mockReturnValue('configured')
  mocks.db.mockResolvedValue({})
  mocks.pay.mockResolvedValue({ paidAt: '2026-10-16T00:00:00Z' })
})
describe('payment route', () => {
  it('rejects unauthorized callers, synthetic identities, origins and forged metadata', async () => {
    mocks.role.mockResolvedValueOnce({ ok: false, response: NextResponse.json({ error: 'denied' }, { status: 403 }) })
    expect((await POST(request({ expectedRevision: 2 }), params)).status).toBe(403)
    mocks.secret.mockReturnValueOnce(null)
    expect((await POST(request({ expectedRevision: 2 }), params)).status).toBe(403)
    expect((await POST(request({ expectedRevision: 2 }, 'https://other.test'), params)).status).toBe(403)
    expect((await POST(request({ expectedRevision: 2, paidByMemberId: 'spoof' }), params)).status).toBe(400)
    expect((await POST(request({ expectedRevision: 0 }), params)).status).toBe(400)
    expect(mocks.pay).not.toHaveBeenCalled()
  })
  it('takes actor identity only from fresh server authorization', async () => {
    expect((await POST(request({ expectedRevision: 2 }), params)).status).toBe(200)
    expect(mocks.role).toHaveBeenCalledWith('/creator-space', 'manage')
    expect(mocks.pay).toHaveBeenCalledWith({}, 'submission', 2, 'editor')
  })
})
