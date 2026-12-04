import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'
import { GET, POST } from '@/app/api/tags/route'
import { PATCH } from '@/app/api/tags/[id]/route'
const mocks = vi.hoisted(() => ({ auth: vi.fn(), role: vi.fn(), db: vi.fn(), create: vi.fn(), list: vi.fn(), update: vi.fn() }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.role }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/api-tags', () => ({ createTag: mocks.create, listTags: mocks.list, updateTag: mocks.update }))
beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue(null); mocks.db.mockResolvedValue({}); mocks.list.mockResolvedValue([]); mocks.role.mockImplementation(async (_page: string, level: string) => level === 'view' ? { ok: true } : { ok: false, response: NextResponse.json({ error: 'denied' }, { status: 403 }) }) })
const request = () => new Request('http://localhost/api/tags', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Tag', color: 'info', expectedRevision: 1 }) })
describe('Tag registry permissions', () => {
  it('allows authenticated reads but refuses editor/viewer mutations before touching data', async () => {
    expect((await GET()).status).toBe(200)
    expect((await POST(request())).status).toBe(403)
    expect((await PATCH(request(), { params: Promise.resolve({ id: 'tag' }) })).status).toBe(403)
    expect(mocks.create).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled()
  })
  it('permits an admin to register a tag', async () => {
    mocks.role.mockResolvedValue({ ok: true }); mocks.create.mockResolvedValue({ id: 'tag', name: 'Tag', color: 'info' })
    expect((await POST(request())).status).toBe(201)
    expect(mocks.role).toHaveBeenCalledWith('/content', 'manage')
  })
})
