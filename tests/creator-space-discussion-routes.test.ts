import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'
import { GET as staffGet, POST as staffPost } from '@/app/api/freelance-review/[id]/messages/route'
import { GET as ownerGet, POST as ownerPost } from '@/app/api/freelance/submissions/[id]/messages/route'
const mocks = vi.hoisted(() => ({ role: vi.fn(), owner: vi.fn(), db: vi.fn(), get: vi.fn(), post: vi.fn(), secret: vi.fn(() => 'configured') }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.role }))
vi.mock('@/lib/creator-portal-auth', () => ({ requireCreatorPortal: mocks.owner }))
vi.mock('@/lib/session-config', () => ({ sessionSecret: mocks.secret }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/creator-space-discussion-route', () => ({ discussionGet: mocks.get, discussionPost: mocks.post }))
const request = new Request('http://localhost/api/messages')
const params = { params: Promise.resolve({ id: 'submission' }) }
beforeEach(() => { vi.clearAllMocks(); mocks.role.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'denied' }, { status: 403 }) }); mocks.owner.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'denied' }, { status: 401 }) }) })
describe('discussion independent principal gates', () => {
  it('refuses unauthenticated owners and non-reviewers before any data access', async () => {
    expect((await staffGet(request, params)).status).toBe(403)
    expect((await staffPost(request, params)).status).toBe(403)
    expect((await ownerGet(request, params)).status).toBe(401)
    expect((await ownerPost(request, params)).status).toBe(401)
    expect(mocks.get).not.toHaveBeenCalled(); expect(mocks.post).not.toHaveBeenCalled()
  })
  it('explains why synthetic dev staff cannot author messages', async () => {
    mocks.role.mockResolvedValue({ ok: true, member: { id: 'dev', name: 'Dev Mode' }, role: 'admin' })
    mocks.secret.mockReturnValueOnce(null as unknown as string)
    const response = await staffPost(request, params)
    expect(response.status).toBe(403)
    expect((await response.json()).error).toMatch(/Dev Mode.*staff/)
    expect(mocks.db).not.toHaveBeenCalled()
    expect(mocks.post).not.toHaveBeenCalled()
  })
  it('passes only server owner identity to message helpers', async () => {
    mocks.owner.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner-a', name: 'Creator' } }); mocks.post.mockResolvedValue(NextResponse.json({ ok: true }))
    await ownerPost(request, params)
    expect(mocks.post).toHaveBeenCalledWith(request, {}, 'submission', { kind: 'creator', id: 'owner-a', name: 'Creator' })
  })
})
