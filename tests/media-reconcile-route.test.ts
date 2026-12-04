import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/storage/operations/[id]/reconcile/route'
const mocks = vi.hoisted(() => ({ gate: vi.fn(), reconcile: vi.fn(), db: vi.fn() }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.gate }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/media-registration', () => ({ reconcileMediaRegistration: mocks.reconcile }))
const context = { params: Promise.resolve({ id: 'operation' }) }
const request = (writerStopped: boolean) => new Request('http://localhost/api/storage/operations/operation/reconcile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ writerStopped }) })
beforeEach(() => { vi.clearAllMocks(); mocks.gate.mockResolvedValue({ ok: true }); mocks.db.mockResolvedValue({ select: () => ({ from: () => ({ where: async () => [{ id: 'operation', ownerId: 'staff' }] }) }) }); mocks.reconcile.mockResolvedValue(true) })
describe('operator media reconciliation boundary', () => {
  it('requires admin and explicit writer-stopped confirmation', async () => {
    mocks.gate.mockResolvedValueOnce({ ok: false, response: new Response(null, { status: 403 }) })
    expect((await POST(request(true), context)).status).toBe(403)
    expect((await POST(request(false), context)).status).toBe(400)
    expect(mocks.reconcile).not.toHaveBeenCalled()
  })
  it('reconciles as the recorded owner and keeps incomplete targets blocked', async () => {
    expect((await POST(request(true), context)).status).toBe(200)
    expect(mocks.reconcile).toHaveBeenCalledWith(expect.anything(), 'operation', 'staff')
    mocks.reconcile.mockResolvedValue(false)
    expect((await POST(request(true), context)).status).toBe(409)
  })
})
