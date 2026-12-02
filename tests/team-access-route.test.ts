import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { getActiveStaffMember, listTeamMembers } from '@/lib/api-team'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, teamMembers } from '@/db/schema'
import { ALL_PAGE_KEYS, type AccountLevel, type PagePermission, type PageKey, accountAccessRevision, resolveConfiguredUserPermissions } from '@/lib/pages'
import { GET, PATCH } from '@/app/api/team/[id]/access/route'

const mocks = vi.hoisted(() => ({ db: vi.fn(), founder: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/api-auth-middleware', () => ({ requireFounder: mocks.founder }))

let db: Awaited<ReturnType<typeof createTestDb>>
const origin = 'https://affiliate.example.test'
const config = { organizationId: 'company', applicationId: 'affiliate', issuer: 'https://auth.example.test/auth/v1' }
const params = (id: string) => ({ params: Promise.resolve({ id }) })

function request(id: string, accountLevel: 'user' | 'admin', pagePermissions: Record<PageKey, PagePermission>, expectedRevision: string) {
  return new Request(`${origin}/api/team/${id}/access`, {
    method: 'PATCH',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ accountLevel, pagePermissions, expectedRevision }),
  })
}

function permissions(visiblePage: PageKey): Record<PageKey, PagePermission> {
  return Object.fromEntries(ALL_PAGE_KEYS.map(page => [page, page === visiblePage ? 'view' : 'hide'])) as Record<PageKey, PagePermission>
}

async function seedOwner() {
  await db.insert(teamMembers).values({ id: 'owner', name: 'Owner', role: 'admin' })
  await db.insert(iamOrganizations).values({ id: config.organizationId, name: 'Company' })
  await db.insert(iamApplications).values({ id: config.applicationId, name: 'Affiliate' })
  await db.insert(iamIdentities).values({ id: 'owner-identity', issuer: config.issuer, subject: '00000000-0000-4000-8000-000000000002', realm: 'staff', username: 'owner', email: 'owner@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ organizationId: config.organizationId, identityId: 'owner-identity', role: 'owner' })
  await db.insert(iamGrants).values({ organizationId: config.organizationId, applicationId: config.applicationId, identityId: 'owner-identity' })
  await db.insert(iamPrincipalMappings).values({ id: 'owner-mapping', ...config, identityId: 'owner-identity', realm: 'staff', staffId: 'owner' })
}

beforeEach(async () => {
  vi.resetAllMocks()
  for (const [key, value] of Object.entries({ AUTH_PROVIDER: 'supabase', SUPABASE_AUTH_URL: 'https://auth.example.test', SUPABASE_AUTH_PUBLIC_KEY: 'sb_publishable_test', SUPABASE_AUTH_ADMIN_KEY: 'sb_secret_test', AUTH_ORGANIZATION_ID: config.organizationId, AUTH_APPLICATION_ID: config.applicationId, AUTH_APP_ORIGIN: origin, SESSION_SECRET: 'synthetic-session-secret' })) vi.stubEnv(key, value)
  db = await createTestDb()
  mocks.db.mockResolvedValue(db)
  mocks.founder.mockResolvedValue({ ok: true, member: { id: 'owner', role: 'admin', accountLevel: 'founder' }, role: 'admin' })
  await seedOwner()
  await db.insert(teamMembers).values([{ id: 'staff', name: 'Staff', role: 'viewer' }, { id: 'other', name: 'Other', role: 'viewer' }])
})
afterEach(() => vi.unstubAllEnvs())

describe('Founder page access route', () => {
  it('projects Founder only from active company-owner IAM and protects that target', async () => {
    const response = await GET(new Request(`${origin}/api/team/owner/access`), params('owner'))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ member: { id: 'owner', accountLevel: 'founder' } })

    const map = permissions('/content')
    const ownerAccess = await GET(new Request(`${origin}/api/team/owner/access`), params('owner'))
    const { revision } = await ownerAccess.json() as { revision: string }
    const patch = await PATCH(request('owner', 'user', map, revision), params('owner'))
    expect(patch.status).toBe(409)
    expect((await db.select({ pagePermissions: teamMembers.pagePermissions }).from(teamMembers).where(eq(teamMembers.id, 'owner')))[0].pagePermissions).toBeNull()
    expect((await getActiveStaffMember(db, 'owner'))?.accountLevel).toBe('founder')
    expect((await listTeamMembers(db)).find(member => member.id === 'owner')?.accountLevel).toBe('founder')
  })

  it('promotes to Admin with full effective access but preserves the configured User matrix on demotion', async () => {
    const initial = await GET(new Request(`${origin}/api/team/staff/access`), params('staff'))
    const { revision } = await initial.json() as { revision: string }
    expect(revision).toBe(accountAccessRevision(null, 'user', resolveConfiguredUserPermissions({ role: 'viewer', allowedPages: null, pagePermissions: null })))
    const custom = permissions('/content')
    const promoted = await PATCH(request('staff', 'admin', custom, revision), params('staff'))
    expect(promoted.status).toBe(200)
    const promotedBody = await promoted.json() as { member: { accountLevel: AccountLevel }; pagePermissions: Record<PageKey, PagePermission>; revision: string }
    expect(promotedBody.member.accountLevel).toBe('admin')
    expect(promotedBody.pagePermissions).toEqual(custom)
    const [storedAdmin] = await db.select({ accountLevel: teamMembers.accountLevel, pagePermissions: teamMembers.pagePermissions })
      .from(teamMembers).where(eq(teamMembers.id, 'staff'))
    expect(storedAdmin.accountLevel).toBe('admin')
    expect(storedAdmin.pagePermissions).toEqual(custom)

    const adminRevision = promotedBody.revision
    const demoted = await PATCH(request('staff', 'user', permissions('/brand-product'), adminRevision), params('staff'))
    expect(demoted.status).toBe(200)
    expect((await demoted.json() as { member: { accountLevel: AccountLevel } }).member.accountLevel).toBe('user')
    const [storedUser] = await db.select({ accountLevel: teamMembers.accountLevel, pagePermissions: teamMembers.pagePermissions })
      .from(teamMembers).where(eq(teamMembers.id, 'staff'))
    expect(storedUser.accountLevel).toBe('user')
    expect(storedUser.pagePermissions).toEqual(permissions('/brand-product'))
  })

  it('grants device management explicitly and clears the grant on demotion', async () => {
    const read = async () => (await GET(new Request(`${origin}/api/team/staff/access`), params('staff'))).json()
    const initial = await read()
    expect(initial.canManageDeviceConnections).toBe(false)
    const req = request('staff', 'admin', permissions('/content'), initial.revision)
    const grant = new Request(req.url, { method: 'PATCH', headers: req.headers, body: JSON.stringify({ ...await req.json(), canManageDeviceConnections: true }) })
    expect((await PATCH(grant, params('staff'))).status).toBe(200)
    const enabled = await read()
    expect(enabled.canManageDeviceConnections).toBe(true)
    expect((await PATCH(request('staff', 'user', permissions('/content'), enabled.revision), params('staff'))).status).toBe(200)
    expect((await read()).canManageDeviceConnections).toBe(false)
  })

  it('uses one locked revision for concurrent edits; exactly one stale writer conflicts', async () => {
    const initial = await GET(new Request(`${origin}/api/team/staff/access`), params('staff'))
    expect(initial.status).toBe(200)
    const { revision } = await initial.json() as { revision: string }
    const [first, second] = await Promise.all([
      PATCH(request('staff', 'user', permissions('/content'), revision), params('staff')),
      PATCH(request('staff', 'user', permissions('/brand-product'), revision), params('staff')),
    ])
    expect([first.status, second.status].sort()).toEqual([200, 409])

    const [stored] = await db.select({ pagePermissions: teamMembers.pagePermissions }).from(teamMembers).where(eq(teamMembers.id, 'staff'))
    const winner = await (first.status === 200 ? first : second).json() as { pagePermissions: Record<PageKey, PagePermission> }
    expect(stored.pagePermissions).toEqual(winner.pagePermissions)
    expect((await db.select({ accountLevel: teamMembers.accountLevel }).from(teamMembers).where(eq(teamMembers.id, 'staff')))[0].accountLevel).toBe('user')
  })

  it('rejects incomplete, all-Hide, extra privilege fields, and stale revisions', async () => {
    const initial = await GET(new Request(`${origin}/api/team/staff/access`), params('staff'))
    const { revision } = await initial.json() as { revision: string }
    const hidden = Object.fromEntries(ALL_PAGE_KEYS.map(page => [page, 'hide'])) as Record<PageKey, PagePermission>
    expect((await PATCH(request('staff', 'user', hidden, revision), params('staff'))).status).toBe(400)
    expect((await PATCH(request('staff', 'user', permissions('/content'), 'stale'), params('staff'))).status).toBe(409)
    const extra = new Request(`${origin}/api/team/staff/access`, { method: 'PATCH', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ accountLevel: 'user', pagePermissions: permissions('/content'), expectedRevision: revision, role: 'admin' }) })
    expect((await PATCH(extra, params('staff'))).status).toBe(400)
    const founder = new Request(`${origin}/api/team/staff/access`, { method: 'PATCH', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ accountLevel: 'founder', pagePermissions: permissions('/content'), expectedRevision: revision }) })
    expect((await PATCH(founder, params('staff'))).status).toBe(400)
  })
})
