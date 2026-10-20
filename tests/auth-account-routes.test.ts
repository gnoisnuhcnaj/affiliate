import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { creators, freelancerProfiles, iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, teamMembers } from '@/db/schema'
import { verifyPasswordHash } from '@/lib/staff-auth'
import { POST as createStaff } from '@/app/api/team/route'
import { PATCH as patchStaff } from '@/app/api/team/[id]/route'
import { POST as enableStaffLogin } from '@/app/api/team/[id]/login/route'
import { POST as resetStaffPassword } from '@/app/api/team/[id]/password/route'
import { POST as createCreator } from '@/app/api/freelancers/route'
import { POST as resetCreatorPassword } from '@/app/api/freelancers/[id]/password/route'
import { PATCH as patchCreator } from '@/app/api/freelancers/[id]/route'

const mocks = vi.hoisted(() => ({ db: vi.fn(), gate: vi.fn(), remote: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/api-auth-middleware', () => ({ requireRole: mocks.gate, requireAuth: vi.fn().mockResolvedValue(null), resolveSessionMember: vi.fn() }))
vi.mock('@/lib/auth/supabase-client', () => ({ createAuthProvider: () => ({ provision: mocks.remote, resetPassword: mocks.remote }) }))

let db: Awaited<ReturnType<typeof createTestDb>>
const scope = { organizationId: 'company', applicationId: 'affiliate', issuer: 'https://auth.example.test/auth/v1' }
const url = 'https://affiliate.example.test'
function req(path: string, data: unknown) {
  return new Request(`${url}${path}`, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(data) })
}
function scopeConfig() {
  vi.stubEnv('AUTH_PROVIDER', 'supabase')
  vi.stubEnv('SUPABASE_AUTH_URL', 'https://auth.example.test')
  vi.stubEnv('SUPABASE_AUTH_PUBLIC_KEY', 'sb_publishable_test')
  vi.stubEnv('SUPABASE_AUTH_ADMIN_KEY', 'sb_secret_test')
  vi.stubEnv('AUTH_ORGANIZATION_ID', scope.organizationId)
  vi.stubEnv('AUTH_APPLICATION_ID', scope.applicationId)
  vi.stubEnv('AUTH_APP_ORIGIN', url)
  vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
  vi.stubEnv('CREDENTIALS_SECRET', 'synthetic-encryption-key')
}
async function seedOwner() {
  await db.insert(iamOrganizations).values({ id: scope.organizationId, name: 'Company' })
  await db.insert(iamApplications).values({ id: scope.applicationId, name: 'Affiliate' })
  await db.insert(teamMembers).values([{ id: 'owner', name: 'Owner', username: 'owner', role: 'admin' }])
  await db.insert(iamIdentities).values({ id: 'owner-identity', issuer: scope.issuer, subject: '00000000-0000-4000-8000-000000000002', realm: 'staff', username: 'owner', email: 'owner@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ organizationId: scope.organizationId, identityId: 'owner-identity', role: 'owner' })
  await db.insert(iamGrants).values({ organizationId: scope.organizationId, applicationId: scope.applicationId, identityId: 'owner-identity' })
  await db.insert(iamPrincipalMappings).values({ id: 'owner-mapping', organizationId: scope.organizationId, applicationId: scope.applicationId, identityId: 'owner-identity', realm: 'staff', staffId: 'owner' })
}

beforeEach(async () => {
  vi.resetAllMocks()
  scopeConfig()
  db = await createTestDb()
  await seedOwner()
  mocks.db.mockResolvedValue(db)
  mocks.gate.mockResolvedValue({ ok: true, member: { id: 'owner', role: 'admin' }, role: 'admin' })
  mocks.remote.mockResolvedValue({ subject: '00000000-0000-4000-8000-000000000001' })
})
afterEach(() => vi.unstubAllEnvs())

describe('normal account management routes', () => {
  it('creates Supabase staff with null local hash and returns 201', async () => {
    const response = await createStaff(req('/api/team', { name: 'Editor', type: 'human', username: 'editor', role: 'editor', email: 'editor@example.test', emailOwnershipConfirmed: true, password: 'synthetic-long-password' }))
    expect(response.status).toBe(201)
    const result = await response.json()
    expect(result).toMatchObject({ id: expect.any(String), state: 'provisioned', identityId: expect.any(String), operationId: expect.any(String) })
    expect((await db.select().from(teamMembers).where(eq(teamMembers.id, result.id)))[0]).toMatchObject({ username: 'editor', passwordHash: null, status: 'active' })
    expect(mocks.remote).toHaveBeenCalledOnce()
  })

  it('keeps uncertain staff reservation and never repeats provider create', async () => {
    mocks.remote.mockRejectedValueOnce(new Error('ambiguous provider result'))
    const response = await createStaff(req('/api/team', { name: 'Editor', type: 'human', username: 'editor', role: 'editor', email: 'editor@example.test', emailOwnershipConfirmed: true, password: 'synthetic-long-password' }))
    expect(response.status).toBe(202)
    const result = await response.json()
    expect(result).toMatchObject({ id: expect.any(String), state: 'uncertain', operationId: expect.any(String) })
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.id, result.identityId)))[0].state).toBe('uncertain')
    const retry = await createStaff(req('/api/team', { name: 'Editor', type: 'human', username: 'editor', role: 'editor', email: 'editor@example.test', emailOwnershipConfirmed: true, password: 'synthetic-long-password' }))
    expect(retry.status).toBe(409)
    expect(mocks.remote).toHaveBeenCalledOnce()
  })

  it('reports auth as unavailable when provider or admin configuration is incomplete', async () => {
    vi.stubEnv('SUPABASE_AUTH_ADMIN_KEY', '')
    const response = await createStaff(req('/api/team', { name: 'Editor', type: 'human', username: 'editor', role: 'editor', email: 'editor@example.test', emailOwnershipConfirmed: true, password: 'synthetic-long-password' }))
    expect(response.status).toBe(503)
    expect(mocks.remote).not.toHaveBeenCalled()
    expect((await db.select().from(teamMembers)).map(member => member.id)).toEqual(['owner'])

    const humanWithoutLogin = await createStaff(req('/api/team', { name: 'No Login Staff', type: 'human' }))
    const agent = await createStaff(req('/api/team', { name: 'Hermes', type: 'agent' }))
    expect(humanWithoutLogin.status).toBe(201)
    expect(agent.status).toBe(201)
    expect(mocks.remote).not.toHaveBeenCalled()
    const profileEdit = await patchStaff(new Request(`${url}/api/team/owner`, { method: 'PATCH', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Owner Updated' }) }), { params: Promise.resolve({ id: 'owner' }) })
    expect(profileEdit.status).toBe(200)
  })

  it('creates freelancer with unusable local password sentinel and creator realm', async () => {
    const response = await createCreator(req('/api/freelancers', { name: 'Freelancer', dateJoin: '2026-10-01', username: 'freelancer', email: 'freelancer@example.test', emailOwnershipConfirmed: true, password: 'synthetic-long-password' }))
    expect(response.status).toBe(201)
    const result = await response.json()
    const profile = (await db.select().from(freelancerProfiles).where(eq(freelancerProfiles.id, result.id)))[0]
    expect(profile.passwordHash).toBe('!supabase-auth-managed!')
    expect(verifyPasswordHash('synthetic-long-password', profile.passwordHash)).toBe(false)
    const mapping = (await db.select().from(iamPrincipalMappings).where(eq(iamPrincipalMappings.creatorProfileId, result.id)))[0]
    expect(mapping.realm).toBe('creator')
  })

  it('enables login only for a credentialless staff member and atomically claims username', async () => {
    await db.insert(teamMembers).values({ id: 'no-login', name: 'No Login', type: 'human', status: 'active', username: null, passwordHash: null })
    const response = await enableStaffLogin(req('/api/team/no-login/login', { username: 'newlogin', email: 'new@example.test', emailOwnershipConfirmed: true, password: 'synthetic-long-password' }), { params: Promise.resolve({ id: 'no-login' }) })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ id: 'no-login', state: 'provisioned', operationId: expect.any(String) })
    expect((await db.select().from(teamMembers).where(eq(teamMembers.id, 'no-login')))[0]).toMatchObject({ username: 'newlogin', passwordHash: null })
    expect((await db.select().from(iamPrincipalMappings).where(eq(iamPrincipalMappings.staffId, 'no-login')))).toHaveLength(1)
  })

  it('requires owner authority before create or reset reaches remote provider', async () => {
    await db.update(iamMemberships).set({ role: 'member' }).where(eq(iamMemberships.identityId, 'owner-identity'))
    const create = await createStaff(req('/api/team', { name: 'Editor', type: 'human', username: 'editor', role: 'editor', email: 'editor@example.test', emailOwnershipConfirmed: true, password: 'synthetic-long-password' }))
    expect(create.status).toBe(409)
    expect(mocks.remote).not.toHaveBeenCalled()
    const reset = await resetStaffPassword(req('/api/team/subject/password', { password: 'synthetic-new-password' }), { params: Promise.resolve({ id: 'subject' }) })
    expect(reset.status).toBe(409)
  })

  it('blocks local credential edits in Supabase mode while allowing ordinary profile edits', async () => {
    const patchStaffRequest = (body: unknown) => new Request(`${url}/api/team/member`, { method: 'PATCH', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const staff = await patchStaff(patchStaffRequest({ name: 'Renamed', password: 'synthetic-password' }), { params: Promise.resolve({ id: 'member' }) })
    expect(staff.status).toBe(400)
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(freelancerProfiles).values({ id: 'profile', creatorId: 'creator', username: 'profile', passwordHash: '!supabase-auth-managed!' })
    const creator = await patchCreator(new Request(`${url}/api/freelancers/profile`, { method: 'PATCH', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify({ expectedRevision: 1, password: 'synthetic-password' }) }), { params: Promise.resolve({ id: 'profile' }) })
    expect(creator.status).toBe(400)
    const profileOnly = await patchCreator(new Request(`${url}/api/freelancers/profile`, { method: 'PATCH', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify({ expectedRevision: 1, name: 'Renamed Creator' }) }), { params: Promise.resolve({ id: 'profile' }) })
    expect(profileOnly.status).toBe(200)
  })

  it('uses dedicated reset route only for provisioned non-self subject and returns no secrets', async () => {
    const id = 'staff-to-reset'
    await db.insert(teamMembers).values({ id, name: 'Target', username: 'target', role: 'editor' })
    await db.insert(iamIdentities).values({ id: 'target-identity', issuer: scope.issuer, subject: '00000000-0000-4000-8000-000000000003', realm: 'staff', username: 'target', email: 'target@example.test', state: 'provisioned' })
    await db.insert(iamMemberships).values({ organizationId: scope.organizationId, identityId: 'target-identity', role: 'member' })
    await db.insert(iamGrants).values({ organizationId: scope.organizationId, applicationId: scope.applicationId, identityId: 'target-identity' })
    await db.insert(iamPrincipalMappings).values({ id: 'target-mapping', organizationId: scope.organizationId, applicationId: scope.applicationId, identityId: 'target-identity', realm: 'staff', staffId: id })
    const response = await resetStaffPassword(req('/api/team/staff-to-reset/password', { password: 'synthetic-new-password' }), { params: Promise.resolve({ id }) })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ state: 'provisioned' })
    expect(mocks.remote).toHaveBeenCalledOnce()
    const self = await resetStaffPassword(req('/api/team/owner/password', { password: 'synthetic-new-password' }), { params: Promise.resolve({ id: 'owner' }) })
    expect(self.status).toBe(409)
    expect(mocks.remote).toHaveBeenCalledOnce()

    const creatorId = 'creator-reset-profile'
    await db.insert(creators).values({ id: 'creator-reset-person', name: 'Creator Reset', nameKey: 'creator reset', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(freelancerProfiles).values({ id: creatorId, creatorId: 'creator-reset-person', username: 'creator-reset', passwordHash: '!supabase-auth-managed!' })
    await db.insert(iamIdentities).values({ id: 'creator-reset-identity', issuer: scope.issuer, subject: '00000000-0000-4000-8000-000000000004', realm: 'creator', username: 'creator-reset', email: 'creator-reset@example.test', state: 'provisioned' })
    await db.insert(iamPrincipalMappings).values({ id: 'creator-reset-mapping', organizationId: scope.organizationId, applicationId: scope.applicationId, identityId: 'creator-reset-identity', realm: 'creator', creatorProfileId: creatorId })
    const creatorReset = await resetCreatorPassword(req(`/api/freelancers/${creatorId}/password`, { password: 'synthetic-creator-new-password' }), { params: Promise.resolve({ id: creatorId }) })
    expect(creatorReset.status).toBe(200)
    expect(await creatorReset.json()).toEqual({ state: 'provisioned' })
    expect(mocks.remote).toHaveBeenCalledTimes(2)
  })
})
