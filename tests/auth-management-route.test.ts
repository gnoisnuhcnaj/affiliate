import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { iamOrganizations, teamMembers } from '@/db/schema'
import { GET as authStatus } from '@/app/api/team/auth/route'
import { POST as bootstrap } from '@/app/api/team/auth/bootstrap/route'

const mocks = vi.hoisted(() => ({ db: vi.fn(), gate: vi.fn(), provision: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/api-auth-middleware', () => ({ requireRole: mocks.gate }))
vi.mock('@/lib/auth/supabase-client', () => ({ createAuthProvider: () => ({ provision: mocks.provision }) }))
let db: Awaited<ReturnType<typeof createTestDb>>

beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubEnv('AUTH_PROVIDER', 'supabase')
  vi.stubEnv('SUPABASE_AUTH_URL', 'https://auth.example.test')
  vi.stubEnv('SUPABASE_AUTH_PUBLIC_KEY', 'sb_publishable_test')
  vi.stubEnv('SUPABASE_AUTH_ADMIN_KEY', 'sb_secret_test')
  vi.stubEnv('AUTH_ORGANIZATION_ID', 'company')
  vi.stubEnv('AUTH_APPLICATION_ID', 'affiliate')
  vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
  vi.stubEnv('AUTH_OWNER_BOOTSTRAP_TOKEN', 'synthetic-operator-token')
  db = await createTestDb()
  await db.insert(teamMembers).values({ id: 'admin', name: 'Admin', username: 'admin', role: 'admin' })
  mocks.db.mockResolvedValue(db)
  mocks.gate.mockResolvedValue({ ok: true, member: { id: 'admin' }, role: 'admin' })
  mocks.provision.mockResolvedValue({ subject: '00000000-0000-4000-8000-000000000001' })
})

describe('admin Auth setup status and first-owner entry', () => {
  it('offers first-owner setup only for an uninitialized company with operator token configured', async () => {
    const result = await (await authStatus()).json()
    expect(result).toMatchObject({ enabled: true, canManage: false, bootstrapAvailable: true, currentStaffId: 'admin', identities: [] })
    expect(JSON.stringify(result)).not.toContain('synthetic-operator-token')
    expect(JSON.stringify(result)).not.toContain('sb_secret_test')
    vi.stubEnv('AUTH_OWNER_BOOTSTRAP_TOKEN', '')
    expect(await (await authStatus()).json()).toMatchObject({ bootstrapAvailable: false })
  })

  it('does not offer to reinitialize an existing company or pending reservation', async () => {
    await db.insert(iamOrganizations).values({ id: 'company', name: 'Reserved' })
    expect(await (await authStatus()).json()).toMatchObject({ bootstrapAvailable: false })
  })

  it('enrolls only the authenticated administrator, never a principal chosen by the browser', async () => {
    const response = await bootstrap(new Request('https://affiliate.example.test/api/team/auth/bootstrap', {
      method: 'POST', headers: { origin: 'https://affiliate.example.test', 'x-auth-bootstrap-token': 'synthetic-operator-token', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@example.test', password: 'synthetic-new-password', emailOwnershipConfirmed: true, staffId: 'someone-else' }),
    }))
    expect(response.status).toBe(200)
    expect(mocks.provision).toHaveBeenCalledOnce()
    const status = await (await authStatus()).json()
    expect(status.bootstrapAvailable).toBe(false)
    expect(status.identities).toEqual([expect.objectContaining({ staffId: 'admin', state: 'provisioned' })])
  })

  it('rejects operator token mismatch before any provisioning', async () => {
    const response = await bootstrap(new Request('https://affiliate.example.test/api/team/auth/bootstrap', {
      method: 'POST', headers: { origin: 'https://affiliate.example.test', 'x-auth-bootstrap-token': 'wrong' },
    }))
    expect(response.status).toBe(401)
    expect(mocks.provision).not.toHaveBeenCalled()
  })
})
