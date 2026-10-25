import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET as canonicalList } from '@/app/api/creator-space/submissions/route'
import { GET as legacyList } from '@/app/api/freelance/submissions/route'
const mocks = vi.hoisted(() => ({ gate: vi.fn(), list: vi.fn() }))
vi.mock('@/lib/creator-portal-auth', () => ({ requireCreatorPortal: mocks.gate, checkCreatorPortalOrigin: vi.fn() }))
vi.mock('@/lib/creator-space-submissions', () => ({ listSubmissions: mocks.list, createSubmission: vi.fn() }))
afterEach(() => vi.clearAllMocks())
describe('canonical and legacy Creator portal routes', () => {
  it('shares owner scope and retains legacy response while mapping canonical fields', async () => {
    const db = {}
    mocks.gate.mockResolvedValue({ ok: true, db, identity: { id: 'owner' } })
    mocks.list.mockResolvedValue([{ id: 'submission', freelancerProfileId: 'owner', freelancerName: 'Creator', followers: [{ kind: 'freelancer', id: 'owner', name: 'Creator' }] }])
    const old = await legacyList(new Request('https://example.test/api/freelance/submissions'))
    const next = await canonicalList(new Request('https://example.test/api/creator-space/submissions'))
    expect((await old.json()).submissions[0]).toHaveProperty('freelancerProfileId', 'owner')
    expect((await next.json()).submissions[0]).toMatchObject({ creatorProfileId: 'owner', creatorName: 'Creator', followers: [{ kind: 'creator' }] })
    expect(mocks.list).toHaveBeenCalledWith(db, expect.objectContaining({ ownerId: 'owner', viewer: { kind: 'freelancer', id: 'owner' } }))
    expect(next.headers.get('cache-control')).toBe('no-store')
  })
  it('does not bypass a denied legacy auth gate', async () => {
    mocks.gate.mockResolvedValue({ ok: false, response: Response.json({ error: 'Unauthorized' }, { status: 401 }) })
    expect((await canonicalList(new Request('https://example.test/api/creator-space/submissions'))).status).toBe(401)
    expect(mocks.list).not.toHaveBeenCalled()
  })
})
