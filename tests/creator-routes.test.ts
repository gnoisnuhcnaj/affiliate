import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'
import { GET, POST } from '@/app/api/creators/route'
import { PATCH } from '@/app/api/creators/[id]/route'
const mocks = vi.hoisted(() => ({ auth: vi.fn(), role: vi.fn(), db: vi.fn(), create: vi.fn(), list: vi.fn(), update: vi.fn() }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.role }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/api-creators', () => ({ createCreator: mocks.create, listCreators: mocks.list, updateCreator: mocks.update }))
beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue(null); mocks.db.mockResolvedValue({}); mocks.list.mockResolvedValue([]); mocks.role.mockImplementation(async (_page: string, level: string) => level === 'view' ? { ok: true } : { ok: false, response: NextResponse.json({ error: 'denied' }, { status: 403 }) }) })
const request = () => new Request('http://localhost/api/creators', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Creator', employmentStatus: 'fulltime', dateJoin: '2026-10-15', expectedRevision: 1 }) })
describe('Creator registry permissions', () => {
  it('allows authenticated view and refuses non-admin writes before touching data', async () => {
    expect((await GET()).status).toBe(200)
    expect((await POST(request())).status).toBe(403)
    expect((await PATCH(request(), { params: Promise.resolve({ id: 'creator' }) })).status).toBe(403)
    expect(mocks.create).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled()
  })
  it('retires standalone registration for admins', async () => {
    mocks.role.mockResolvedValue({ ok: true }); mocks.create.mockResolvedValue({ id: 'creator' })
    expect((await POST(request())).status).toBe(410)
    expect(mocks.role).toHaveBeenCalledWith('/team', 'edit')
  })
})
