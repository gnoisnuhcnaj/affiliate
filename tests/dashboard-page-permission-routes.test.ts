import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ permission: vi.fn(), db: vi.fn() }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.permission, requireAffiliateLinkAccess: (value: unknown) => value }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db, getDb: mocks.db }))
beforeEach(() => { vi.clearAllMocks(); mocks.permission.mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) }) })

describe('dashboard API rejects denied page actions before accessing data', () => {
  it('denies Account creation at Edit', async () => {
    const { POST } = await import('@/app/api/accounts/route')
    expect((await POST(new Request('http://localhost/api/accounts', { method: 'POST' }))).status).toBe(403)
    expect(mocks.permission).toHaveBeenCalledWith('/accounts', 'edit')
    expect(mocks.db).not.toHaveBeenCalled()
  })
  it('denies direct Content creation at Edit', async () => {
    const { POST } = await import('@/app/api/contents/route')
    expect((await POST(new Request('http://localhost/api/contents', { method: 'POST' }))).status).toBe(403)
    expect(mocks.permission).toHaveBeenCalledWith('/content', 'edit')
    expect(mocks.db).not.toHaveBeenCalled()
  })
  it('denies payment marking without Creator Space Manage', async () => {
    const { POST } = await import('@/app/api/creator-space/review/[id]/payment/route')
    expect((await POST(new Request('http://localhost/api/creator-space/review/item/payment', { method: 'POST' }), { params: Promise.resolve({ id: 'item' }) })).status).toBe(403)
    expect(mocks.permission).toHaveBeenCalledWith('/creator-space', 'manage')
    expect(mocks.db).not.toHaveBeenCalled()
  })
  it('denies scoped options when the consuming page is hidden', async () => {
    const { GET } = await import('@/app/api/options/route')
    expect((await GET(new Request('http://localhost/api/options?scope=uploaded'))).status).toBe(403)
    expect(mocks.permission).toHaveBeenCalledWith('/uploaded', 'view')
    expect(mocks.db).not.toHaveBeenCalled()
  })
})
