import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { GET, POST } from '@/app/api/team/invitations/route'
import { DELETE } from '@/app/api/team/invitations/[id]/route'

const mocks = vi.hoisted(() => ({ gate: vi.fn(), owner: vi.fn(), config: vi.fn(), db: vi.fn(), create: vi.fn(), list: vi.fn(), revoke: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/api-auth-middleware', () => ({ requireRole: mocks.gate }))
vi.mock('@/lib/auth/admin-access', () => ({ requireCompanyOwner: mocks.owner }))
vi.mock('@/lib/auth/self-service', () => ({ requireInvitationConfig: mocks.config }))
vi.mock('@/lib/auth/invitations', () => ({ createInvitation: mocks.create }))
vi.mock('@/lib/auth/invitation-store', () => ({ listInvitationRecords: mocks.list, revokeInvitationRecord: mocks.revoke }))
const config = { provider: 'supabase', issuer: 'https://auth.example.test/auth/v1', organizationId: 'org', applicationId: 'app', appOrigin: 'https://app.example.test' }
function request(body: unknown = {}, origin = config.appOrigin) { return new Request(`${config.appOrigin}/api/team/invitations`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) }) }
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('AUTH_APP_ORIGIN', config.appOrigin)
  mocks.gate.mockResolvedValue({ ok: true, member: { id: 'owner', role: 'admin' } })
  mocks.owner.mockResolvedValue({})
  mocks.config.mockReturnValue(config)
  mocks.db.mockResolvedValue({})
})
afterEach(() => vi.unstubAllEnvs())

describe('admin invitation HTTP authority and one-time raw link disclosure', () => {
  it('creates only the selected realm and returns a canonical-origin fragment link', async () => {
    const token = `in1_${'a'.repeat(43)}`
    mocks.create.mockResolvedValue({ invitation: { id: 'invite', expiresAt: '2026-10-22T00:00:00Z' }, token })
    const response = await POST(request({ realm: 'creator' }))
    expect(response.status).toBe(201)
    const data = await response.json()
    const url = new URL(data.url)
    expect(url.origin).toBe(config.appOrigin)
    expect(url.pathname).toBe('/join')
    expect(url.search).toBe('')
    expect(new URLSearchParams(url.hash.slice(1)).get('token')).toBe(token)
    expect(mocks.create).toHaveBeenCalledWith({}, config, { realm: 'creator', inviterStaffId: 'owner' })
    expect(response.headers.get('cache-control')).toContain('no-store')
  })

  it('does not accept requested roles, identities or emails from the admin link-generation body', async () => {
    expect((await POST(request({ realm: 'staff', role: 'admin' }))).status).toBe(400)
    expect((await POST(request({ realm: 'staff', email: 'person@example.test' }))).status).toBe(400)
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('requires company-owner authority to list or revoke invitations', async () => {
    mocks.owner.mockRejectedValue(new Error('synthetic-forbidden'))
    expect((await GET()).status).toBe(503)
    expect((await DELETE(request(), { params: Promise.resolve({ id: 'invite' }) })).status).toBe(503)
    expect(mocks.list).not.toHaveBeenCalled()
    expect(mocks.revoke).not.toHaveBeenCalled()
  })

  it('denies non-admins and cross-origin requests without generating a token', async () => {
    mocks.gate.mockResolvedValue({ ok: false, response: Response.json({ error: 'Forbidden' }, { status: 403 }) })
    expect((await POST(request({ realm: 'staff' }))).status).toBe(403)
    expect((await POST(request({ realm: 'staff' }, 'https://foreign.example.test'))).status).toBe(403)
    expect(mocks.create).not.toHaveBeenCalled()
  })
})
