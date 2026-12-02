import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { agentClients, iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, teamMembers, workspaceMembers, workspaces } from '@/db/schema'
import { GET, POST } from '@/app/api/internal-inventory/setup/route'

const mocks = vi.hoisted(() => ({ db: vi.fn(), runtime: vi.fn(), session: vi.fn(), cookie: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/auth/runtime', () => ({ resolveProviderSession: mocks.session }))
vi.mock('@/lib/agent-auth/internal-inventory-runtime', () => ({ getInternalInventoryRuntimeConnection: mocks.runtime }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: mocks.cookie }) }))

const origin = 'https://app.example.test'
const issuer = 'https://auth.example.test/auth/v1'
const token = `sb1_${'a'.repeat(43)}`
const binding = { workspaceId: 'office-inventory', organizationId: 'company', applicationId: 'affiliate', origin }
const founder = { staffId: 'founder', identityId: 'founder-identity', mappingId: 'founder-mapping', subject: '00000000-0000-4000-8000-000000000001' }

let db: Awaited<ReturnType<typeof createTestDb>>

function request(body?: unknown) {
  return new Request(`${origin}/api/internal-inventory/setup`, body === undefined ? { method: 'GET' } : {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
}

function sessionFor(staffId: string, identityId: string, mappingId: string, organizationId = 'company', applicationId = 'affiliate', subject = founder.subject) {
  return {
    identityId, subject, principalId: staffId,
    mapping: { id: mappingId, realm: 'staff', staffId, organizationId, applicationId, active: true },
    envelope: { issuer, organizationId, applicationId, realm: 'staff' },
  }
}

async function seedFounder() {
  await db.insert(iamOrganizations).values({ id: 'company', name: 'Company' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(teamMembers).values({ id: 'founder', name: 'Founder', type: 'human', status: 'active', role: 'admin' })
  await db.insert(iamIdentities).values({ id: 'founder-identity', issuer, subject: '00000000-0000-4000-8000-000000000001', realm: 'staff', username: 'founder', email: 'founder@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ organizationId: 'company', identityId: 'founder-identity', role: 'owner' })
  await db.insert(iamGrants).values({ organizationId: 'company', applicationId: 'affiliate', identityId: 'founder-identity' })
  await db.insert(iamPrincipalMappings).values({ id: 'founder-mapping', organizationId: 'company', applicationId: 'affiliate', identityId: 'founder-identity', realm: 'staff', staffId: 'founder' })
}

beforeEach(async () => {
  vi.resetAllMocks()
  for (const [key, value] of Object.entries({
    AUTH_PROVIDER: 'supabase', SUPABASE_AUTH_URL: 'https://auth.example.test', SUPABASE_AUTH_PUBLIC_KEY: 'sb_publishable_test',
    AUTH_ORGANIZATION_ID: 'company', AUTH_APPLICATION_ID: 'affiliate', AUTH_APP_ORIGIN: origin,
    INTERNAL_INVENTORY_ENABLED: 'true', INTERNAL_INVENTORY_WORKSPACE_ID: 'office-inventory',
  })) vi.stubEnv(key, value)
  db = await createTestDb()
  await seedFounder()
  mocks.db.mockResolvedValue(db)
  mocks.cookie.mockReturnValue({ value: token })
  mocks.session.mockResolvedValue(sessionFor(founder.staffId, founder.identityId, founder.mappingId))
  mocks.runtime.mockResolvedValue({ db, origin, binding })
})
afterEach(() => vi.unstubAllEnvs())

async function workspaceRows() {
  return db.select().from(workspaces)
}
async function memberRows() {
  return db.select().from(workspaceMembers)
}

describe('internal inventory activation', () => {
  it('activates the exact configured workspace once and is idempotent', async () => {
    const first = await POST(request({ name: 'Perangkat kantor' }))
    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ status: 'active', created: true })

    const second = await POST(request({ name: 'Perangkat kantor' }))
    expect(second.status).toBe(200)
    expect(await second.json()).toEqual({ status: 'active', created: false })

    expect(await workspaceRows()).toEqual([expect.objectContaining({ id: 'office-inventory', organizationId: 'company', applicationId: 'affiliate', name: 'Perangkat kantor', active: true })])
    expect(await memberRows()).toEqual([expect.objectContaining({ workspaceId: 'office-inventory', identityId: founder.identityId, mappingId: founder.mappingId, organizationId: 'company', applicationId: 'affiliate', active: true })])
    expect(await db.select().from(agentClients)).toHaveLength(0)
  })

  it('does not adopt or overwrite a conflicting workspace or member', async () => {
    await POST(request({ name: 'Perangkat kantor' }))
    expect((await POST(request({ name: 'Nama lain' }))).status).toBe(409)
    expect((await workspaceRows())[0].name).toBe('Perangkat kantor')
    expect(await memberRows()).toHaveLength(1)

    await db.delete(workspaceMembers)
    await db.delete(workspaces)
    await db.insert(workspaces).values({ id: 'other-workspace', organizationId: 'company', applicationId: 'affiliate', name: 'Lain' })
    expect((await POST(request({ name: 'Lain' }))).status).toBe(409)
    expect(await memberRows()).toHaveLength(0)
  })

  it('denies an active admin who is not the company owner without writing', async () => {
    await db.insert(teamMembers).values({ id: 'admin', name: 'Admin', type: 'human', status: 'active', role: 'admin' })
    await db.insert(iamIdentities).values({ id: 'admin-identity', issuer, subject: '00000000-0000-4000-8000-000000000002', realm: 'staff', username: 'admin', email: 'admin@example.test', state: 'provisioned' })
    await db.insert(iamMemberships).values({ organizationId: 'company', identityId: 'admin-identity', role: 'member' })
    await db.insert(iamGrants).values({ organizationId: 'company', applicationId: 'affiliate', identityId: 'admin-identity' })
    await db.insert(iamPrincipalMappings).values({ id: 'admin-mapping', organizationId: 'company', applicationId: 'affiliate', identityId: 'admin-identity', realm: 'staff', staffId: 'admin' })
    mocks.session.mockResolvedValue(sessionFor('admin', 'admin-identity', 'admin-mapping', 'company', 'affiliate', '00000000-0000-4000-8000-000000000002'))

    expect((await GET()).status).toBe(403)
    expect((await POST(request({ name: 'Perangkat kantor' }))).status).toBe(403)
    expect(await workspaceRows()).toHaveLength(0)
    expect(await memberRows()).toHaveLength(0)
  })

  it('rejects a verified session outside the exact configured organization/application/issuer scope', async () => {
    await db.insert(iamOrganizations).values({ id: 'other-company', name: 'Other' })
    mocks.session.mockResolvedValue(sessionFor(founder.staffId, founder.identityId, founder.mappingId, 'other-company', 'affiliate'))

    expect((await POST(request({ name: 'Perangkat kantor' }))).status).toBe(403)
    expect(await workspaceRows()).toHaveLength(0)
    expect(await memberRows()).toHaveLength(0)

    const wrongIssuer = sessionFor(founder.staffId, founder.identityId, founder.mappingId)
    wrongIssuer.envelope.issuer = 'https://other-auth.example.test/auth/v1'
    mocks.session.mockResolvedValue(wrongIssuer)
    expect((await POST(request({ name: 'Perangkat kantor' }))).status).toBe(403)
    expect(await workspaceRows()).toHaveLength(0)
    expect(await memberRows()).toHaveLength(0)
  })

  it('reports coarse not_ready and performs no writes when runtime prerequisites are absent', async () => {
    mocks.runtime.mockRejectedValue(new Error('disabled or unconfigured'))

    const status = await GET()
    expect(status.status).toBe(200)
    expect(await status.json()).toEqual({ status: 'not_ready' })

    const activation = await POST(request({ name: 'Perangkat kantor' }))
    expect(activation.status).toBe(503)
    expect(await activation.json()).toEqual({ status: 'not_ready' })
    expect(await workspaceRows()).toHaveLength(0)
    expect(await memberRows()).toHaveLength(0)
  })

  it('requires the exact verified session and rejects unauthenticated or cross-origin writes', async () => {
    mocks.session.mockResolvedValue(null)
    expect((await GET()).status).toBe(401)
    expect((await POST(request({ name: 'Perangkat kantor' }))).status).toBe(401)
    expect(await workspaceRows()).toHaveLength(0)

    mocks.session.mockResolvedValue(sessionFor(founder.staffId, founder.identityId, founder.mappingId))
    const crossOrigin = new Request(`${origin}/api/internal-inventory/setup`, {
      method: 'POST', headers: { Origin: 'https://other.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Perangkat kantor' }),
    })
    expect((await POST(crossOrigin)).status).toBe(403)
    expect(await workspaceRows()).toHaveLength(0)
  })

  it('reports ready before activation and active after, without changing IAM', async () => {
    const before = await db.select({ revision: iamIdentities.revision, state: iamIdentities.state }).from(iamIdentities).where(eq(iamIdentities.id, founder.identityId))
    expect((await GET()).status).toBe(200)
    expect((await (await GET()).json())).toEqual({ status: 'ready' })
    await POST(request({ name: 'Perangkat kantor' }))
    expect((await (await GET()).json())).toEqual({ status: 'active' })
    expect(await db.select({ revision: iamIdentities.revision, state: iamIdentities.state }).from(iamIdentities).where(eq(iamIdentities.id, founder.identityId))).toEqual(before)
    expect(await db.select().from(iamMemberships)).toEqual([expect.objectContaining({ identityId: founder.identityId, role: 'owner' })])
  })

  it('completes a missing exact member on an exact workspace and reports conflict for any other member', async () => {
    await db.insert(workspaces).values({ id: 'office-inventory', organizationId: 'company', applicationId: 'affiliate', name: 'Perangkat kantor' })
    expect(await (await GET()).json()).toEqual({ status: 'ready' })
    const completed = await POST(request({ name: 'Perangkat kantor' }))
    expect(await completed.json()).toEqual({ status: 'active', created: false })
    expect(await memberRows()).toHaveLength(1)

    await db.update(workspaceMembers).set({ active: false })
    expect(await (await GET()).json()).toEqual({ status: 'conflict' })
    expect((await POST(request({ name: 'Perangkat kantor' }))).status).toBe(409)
  })

  it('reports conflict without writing when another workspace exists for the configured scope', async () => {
    await db.insert(workspaces).values({ id: 'other-workspace', organizationId: 'company', applicationId: 'affiliate', name: 'Lain' })
    expect(await (await GET()).json()).toEqual({ status: 'conflict' })
    expect((await POST(request({ name: 'Lain' }))).status).toBe(409)
    expect(await workspaceRows()).toHaveLength(1)
    expect(await memberRows()).toHaveLength(0)
  })

  it('never adopts a same-id workspace registered under another company scope', async () => {
    await db.insert(iamOrganizations).values({ id: 'other-company', name: 'Other' })
    await db.insert(workspaces).values({ id: 'office-inventory', organizationId: 'other-company', applicationId: 'affiliate', name: 'Perangkat kantor' })
    expect(await (await GET()).json()).toEqual({ status: 'conflict' })
    expect((await POST(request({ name: 'Perangkat kantor' }))).status).toBe(409)
    expect(await workspaceRows()).toHaveLength(1)
    expect((await workspaceRows())[0].organizationId).toBe('other-company')
    expect(await memberRows()).toHaveLength(0)
  })
})
