import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { teamMembers } from '@/db/schema'
import { POST } from '@/app/api/setup/owner/route'
import { POST as legacyBootstrap } from '@/app/api/setup/bootstrap-admin/route'

const mocks = vi.hoisted(() => ({ db: vi.fn(), provision: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/auth/supabase-client', () => ({ createAuthProvider: () => ({ provision: mocks.provision }) }))
let db: Awaited<ReturnType<typeof createTestDb>>
const body = { name: 'Owner', username: 'owner', email: 'owner@example.test', password: 'synthetic-owner-password', emailOwnershipConfirmed: true }
function request(token = 'synthetic-operator-token', origin = 'https://affiliate.example.test') {
  return new Request('https://affiliate.example.test/api/setup/owner', { method: 'POST',
    headers: { origin, 'x-auth-bootstrap-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) })
}
beforeEach(async () => {
  vi.resetAllMocks()
  for (const [key, value] of Object.entries({ AUTH_PROVIDER: 'supabase', SUPABASE_AUTH_URL: 'https://auth.example.test',
    SUPABASE_AUTH_PUBLIC_KEY: 'sb_publishable_test', SUPABASE_AUTH_ADMIN_KEY: 'sb_secret_test', AUTH_ORGANIZATION_ID: 'company',
    AUTH_APPLICATION_ID: 'affiliate', AUTH_APP_ORIGIN: 'https://affiliate.example.test', AUTH_OWNER_BOOTSTRAP_TOKEN: 'synthetic-operator-token',
    SESSION_SECRET: 'synthetic-session-secret', CREDENTIALS_SECRET: 'synthetic-encryption-key', BOOTSTRAP_ADMIN_TOKEN: 'synthetic-legacy-token' })) vi.stubEnv(key, value)
  db = await createTestDb(); mocks.db.mockResolvedValue(db)
  mocks.provision.mockResolvedValue({ subject: '00000000-0000-4000-8000-000000000001' })
})

describe('fresh owner route without legacy session', () => {
  it('creates the first owner without cookies and never issues an app session', async () => {
    const response = await POST(request())
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ state: 'provisioned', next: '/login' })
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect((await db.select().from(teamMembers))[0].passwordHash).toBeNull()
  })
  it('accepts the configured public origin when proxy request URL is internal', async () => {
    const forwarded = new Request('http://0.0.0.0:3000/api/setup/owner', { method: 'POST', headers: {
      origin: 'https://affiliate.example.test', 'x-auth-bootstrap-token': 'synthetic-operator-token', 'content-type': 'application/json',
    }, body: JSON.stringify(body) })
    expect((await POST(forwarded)).status).toBe(201)
    expect(mocks.provision).toHaveBeenCalledOnce()
  })
  it('rejects wrong token/origin before database access and disables when secret missing', async () => {
    expect((await POST(request('wrong'))).status).toBe(401)
    expect((await POST(request('synthetic-operator-token', 'https://other.example.test'))).status).toBe(403)
    expect(mocks.db).not.toHaveBeenCalled()
    vi.stubEnv('AUTH_OWNER_BOOTSTRAP_TOKEN', '')
    expect((await POST(request())).status).toBe(404)
  })
  it.each(['SESSION_SECRET', 'CREDENTIALS_SECRET', 'SUPABASE_AUTH_ADMIN_KEY'])('rejects missing %s before reserving staff', async key => {
    vi.stubEnv(key, ''); vi.stubEnv('DASHBOARD_PASSWORD', '')
    expect((await POST(request())).status).toBe(503)
    expect(await db.select().from(teamMembers)).toEqual([])
    expect(mocks.provision).not.toHaveBeenCalled()
  })
  it('refuses existing staff and preserves them', async () => {
    await db.insert(teamMembers).values({ id: 'existing', name: 'Existing' })
    expect((await POST(request())).status).toBe(409)
    expect(mocks.provision).not.toHaveBeenCalled()
    expect(await db.select().from(teamMembers)).toHaveLength(1)
  })
  it('returns uncertain recovery identifiers without exposing submitted credentials', async () => {
    mocks.provision.mockRejectedValueOnce(new Error('private transport details'))
    const response = await POST(request())
    expect(response.status).toBe(202)
    const result = await response.json()
    expect(result).toMatchObject({ state: 'uncertain', operationId: expect.any(String), staffId: expect.any(String) })
    expect(JSON.stringify(result)).not.toContain(body.password)
    expect((await POST(request())).status).toBe(409)
    expect(mocks.provision).toHaveBeenCalledOnce()
  })
  it('disables the competing legacy bootstrap in Supabase mode', async () => {
    const response = await legacyBootstrap(new Request('https://affiliate.example.test/api/setup/bootstrap-admin', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: 'synthetic-legacy-token', name: 'Legacy', username: 'legacy', password: 'synthetic-password' }) }))
    expect(response.status).toBe(404)
    expect(await db.select().from(teamMembers)).toEqual([])
  })
})
