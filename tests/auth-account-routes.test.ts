import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { POST as createStaff } from '@/app/api/team/route'
import { PATCH as patchStaff } from '@/app/api/team/[id]/route'
import { POST as enableStaffLogin } from '@/app/api/team/[id]/login/route'
import { POST as resetStaffPassword } from '@/app/api/team/[id]/password/route'
import { POST as createCreator } from '@/app/api/freelancers/route'
import { POST as resetCreatorPassword } from '@/app/api/freelancers/[id]/password/route'
import { PATCH as patchCreator } from '@/app/api/freelancers/[id]/route'

const mocks = vi.hoisted(() => ({ db: vi.fn(), gate: vi.fn(), remote: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/api-auth-middleware', () => ({ requireRole: mocks.gate, requirePagePermission: mocks.gate, requireFounder: mocks.gate, requireAuth: vi.fn().mockResolvedValue(null), resolveSessionMember: vi.fn() }))
vi.mock('@/lib/auth/supabase-client', () => ({ createAuthProvider: () => ({ provision: mocks.remote, resetPassword: mocks.remote, sendRecovery: mocks.remote }) }))
let db: Awaited<ReturnType<typeof createTestDb>>
const scope = { organizationId: 'company', applicationId: 'affiliate', issuer: 'https://auth.example.test/auth/v1' }
const url = 'https://affiliate.example.test'
const req = (path: string, data: unknown) => new Request(`${url}${path}`, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(data) })
beforeEach(async () => {
  vi.resetAllMocks()
  for (const [key, value] of Object.entries({ AUTH_PROVIDER: 'supabase', SUPABASE_AUTH_URL: 'https://auth.example.test', SUPABASE_AUTH_PUBLIC_KEY: 'sb_publishable_test', SUPABASE_AUTH_ADMIN_KEY: 'sb_secret_test', AUTH_ORGANIZATION_ID: 'company', AUTH_APPLICATION_ID: 'affiliate', AUTH_APP_ORIGIN: url, SESSION_SECRET: 'synthetic-session-secret', CREDENTIALS_SECRET: 'synthetic-encryption-key', AUTH_SELF_SERVICE_ENABLED: 'true' })) vi.stubEnv(key, value)
  db = await createTestDb()
  await db.insert(iamOrganizations).values({ id: 'company', name: 'Company' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(teamMembers).values({ id: 'owner', name: 'Owner', username: 'owner', role: 'admin' })
  await db.insert(iamIdentities).values({ id: 'owner-identity', issuer: scope.issuer, subject: '00000000-0000-4000-8000-000000000002', realm: 'staff', username: 'owner', email: 'owner@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ organizationId: 'company', identityId: 'owner-identity', role: 'owner' })
  await db.insert(iamGrants).values({ organizationId: 'company', applicationId: 'affiliate', identityId: 'owner-identity' })
  await db.insert(iamPrincipalMappings).values({ id: 'owner-mapping', ...scope, identityId: 'owner-identity', realm: 'staff', staffId: 'owner' })
  await db.insert(iamProvisionOperations).values({ id: 'owner-operation', identityId: 'owner-identity', createdByStaffId: 'owner', state: 'provisioned', emailOwnershipConfirmed: true })
  mocks.db.mockResolvedValue(db)
  mocks.gate.mockResolvedValue({ ok: true, member: { id: 'owner', role: 'admin' }, role: 'admin' })
  mocks.remote.mockResolvedValue(undefined)
})
afterEach(() => vi.unstubAllEnvs())

describe('normal management uses invitations rather than admin-filled credentials', () => {
  it('sets an existing Creator password without SMTP or verified-email proof', async () => {
    vi.stubEnv('AUTH_SELF_SERVICE_ENABLED', 'false')
    await db.insert(creators).values({ id: 'creator-reset', name: 'Creator', nameKey: 'creator-reset', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'profile-reset', creatorId: 'creator-reset', username: 'creator-reset', passwordHash: '!supabase-auth-managed!' })
    const subject = '00000000-0000-4000-8000-000000000003'
    await db.insert(iamIdentities).values({ id: 'creator-reset-identity', issuer: scope.issuer, subject, realm: 'creator', username: 'creator-reset', email: 'creator-reset@example.test', state: 'provisioned' })
    await db.insert(iamPrincipalMappings).values({ id: 'creator-reset-mapping', ...scope, identityId: 'creator-reset-identity', realm: 'creator', creatorProfileId: 'profile-reset' })
    const response = await resetCreatorPassword(req('/api/freelancers/profile-reset/password', { password: 'abcdef' }), { params: Promise.resolve({ id: 'profile-reset' }) })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ state: 'provisioned' })
    expect(mocks.remote).toHaveBeenCalledWith(subject, 'abcdef')
  })

  it('retires direct Supabase Staff and Creator creation before provider work', async () => {
    const input = { name: 'Person', type: 'human', username: 'person', email: 'person@example.test', emailOwnershipConfirmed: true, password: 'synthetic-password' }
    expect((await createStaff(req('/api/team', input))).status).toBe(400)
    expect((await createCreator(req('/api/freelancers', input))).status).toBe(410)
    expect(await db.select().from(teamMembers)).toHaveLength(1)
    expect(mocks.remote).not.toHaveBeenCalled()
  })

  it('preserves operational human/agent creation and profile editing without an admin key', async () => {
    vi.stubEnv('SUPABASE_AUTH_ADMIN_KEY', '')
    const created = await createStaff(req('/api/team', { name: 'No Login', type: 'human' }))
    expect(created.status).toBe(201)
    const { id } = await created.json() as { id: string }
    expect((await createStaff(req('/api/team', { name: 'Hermes', type: 'agent' }))).status).toBe(201)
    expect((await patchStaff(req(`/api/team/${id}`, { name: 'No Login Updated' }), { params: Promise.resolve({ id }) })).status).toBe(200)
    expect((await patchStaff(req('/api/team/owner', { name: 'Owner Updated' }), { params: Promise.resolve({ id: 'owner' }) })).status).toBe(409)
    expect(mocks.remote).not.toHaveBeenCalled()
  })

  it('retires login-enable instead of adopting an operational principal', async () => {
    await db.insert(teamMembers).values({ id: 'no-login', name: 'No Login', type: 'human' })
    expect((await enableStaffLogin(req('/api/team/no-login/login', {}))).status).toBe(410)
    expect((await db.select().from(teamMembers).where(eq(teamMembers.id, 'no-login')))[0].username).toBeNull()
    expect(mocks.remote).not.toHaveBeenCalled()
  })

  it('rejects empty payload and owner self-reset without provider work', async () => {
    expect((await resetStaffPassword(req('/api/team/owner/password', { password: 'abcdef' }), { params: Promise.resolve({ id: 'owner' }) })).status).toBe(409)
    expect((await resetStaffPassword(req('/api/team/owner/password', {}), { params: Promise.resolve({ id: 'owner' }) })).status).toBe(400)
    expect(mocks.remote).not.toHaveBeenCalled()
  })

  it('requires owner authority for password assignment', async () => {
    await db.update(iamMemberships).set({ role: 'member' })
    expect((await resetStaffPassword(req('/api/team/owner/password', { password: 'abcdef' }), { params: Promise.resolve({ id: 'owner' }) })).status).toBe(409)
    expect(mocks.remote).not.toHaveBeenCalled()
    vi.stubEnv('AUTH_SELF_SERVICE_ENABLED', 'false')
    expect((await resetCreatorPassword(req('/api/freelancers/profile/password', { password: 'abcdef' }), { params: Promise.resolve({ id: 'profile' }) })).status).toBe(409)
  })

  it('preserves profile-only edits and rejects credentials/date mutation for Creator', async () => {
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'profile', creatorId: 'creator', username: 'profile', passwordHash: '!supabase-auth-managed!' })
    const params = { params: Promise.resolve({ id: 'profile' }) }
    expect((await patchCreator(req('/api/freelancers/profile', { expectedRevision: 1, password: 'synthetic-password' }), params)).status).toBe(400)
    expect((await patchCreator(req('/api/freelancers/profile', { expectedRevision: 1, dateJoin: '2000-01-01' }), params)).status).toBe(400)
    expect((await patchCreator(req('/api/freelancers/profile', { expectedRevision: 1, firstName: 'Renamed', lastName: 'Creator' }), params)).status).toBe(200)
    expect((await db.select().from(creators).where(eq(creators.id, 'creator')))[0]).toMatchObject({ name: 'Renamed Creator', firstName: 'Renamed', lastName: 'Creator', dateJoin: '2026-10-01' })
  })
})
