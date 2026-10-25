import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, iamApplications, iamAudit, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { getAccountManagement, listPrincipalAuthViews } from '@/lib/auth/account-management'

let db: Awaited<ReturnType<typeof createTestDb>>
const issuer = 'https://auth.example.test/auth/v1'
const subject = '00000000-0000-4000-8000-000000000001'

beforeEach(async () => {
  vi.stubEnv('AUTH_PROVIDER', 'supabase')
  vi.stubEnv('SUPABASE_AUTH_URL', 'https://auth.example.test')
  vi.stubEnv('SUPABASE_AUTH_PUBLIC_KEY', 'sb_publishable_test')
  vi.stubEnv('SUPABASE_AUTH_ADMIN_KEY', 'sb_secret_test')
  vi.stubEnv('AUTH_ORGANIZATION_ID', 'company')
  vi.stubEnv('AUTH_APPLICATION_ID', 'affiliate')
  vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
  db = await createTestDb()
  await db.insert(iamOrganizations).values({ id: 'company', name: 'Company' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(teamMembers).values([{ id: 'owner', name: 'Owner', username: 'owner', role: 'admin' }, { id: 'target', name: 'Target', username: 'target', role: 'editor' }])
  await db.insert(iamIdentities).values([
    { id: 'owner-identity', issuer, subject: '00000000-0000-4000-8000-000000000002', realm: 'staff', username: 'owner', email: 'owner@example.test', state: 'provisioned' },
    { id: 'target-identity', issuer, subject, realm: 'staff', username: 'target', email: 'target@example.test', state: 'uncertain' },
  ])
  await db.insert(iamMemberships).values([{ organizationId: 'company', identityId: 'owner-identity', role: 'owner' }, { organizationId: 'company', identityId: 'target-identity', role: 'member' }])
  await db.insert(iamGrants).values([{ organizationId: 'company', applicationId: 'affiliate', identityId: 'owner-identity' }, { organizationId: 'company', applicationId: 'affiliate', identityId: 'target-identity' }])
  await db.insert(iamPrincipalMappings).values([
    { id: 'owner-mapping', organizationId: 'company', applicationId: 'affiliate', identityId: 'owner-identity', realm: 'staff', staffId: 'owner' },
    { id: 'target-mapping', organizationId: 'company', applicationId: 'affiliate', identityId: 'target-identity', realm: 'staff', staffId: 'target' },
  ])
  await db.insert(iamProvisionOperations).values({ id: 'target-operation', identityId: 'target-identity', createdByStaffId: 'owner', state: 'provisioned', emailOwnershipConfirmed: true })
  await db.insert(iamAudit).values({ id: 'reset-proof', identityId: 'target-identity', actorStaffId: 'owner', action: 'reset_uncertain' })
})

afterEach(() => vi.unstubAllEnvs())

describe('account Auth metadata', () => {
  it('keeps mapped identities marked when the app is in legacy mode without exposing scoped IDs', async () => {
    vi.stubEnv('AUTH_PROVIDER', 'legacy')
    const legacy = { provider: 'legacy' as const, canManage: true, currentStaffId: 'owner' }
    const views = await listPrincipalAuthViews(db, 'staff', ['owner', 'target'], 'owner', legacy)
    expect(views.get('target')).toEqual({ state: 'uncertain' })
  })

  it('allows reset after proven identity reset uncertainty when operation state remains provisioned', async () => {
    const managed = { provider: 'supabase' as const, canManage: true, currentStaffId: 'owner' }
    const views = await listPrincipalAuthViews(db, 'staff', ['owner', 'target'], 'owner', managed)
    expect(views.get('target')).toEqual({ state: 'uncertain', identityId: 'target-identity', operationId: 'target-operation', canReset: true, email: 'target@example.test', emailVerified: false })
    expect(views.get('owner')?.canReset).toBe(false)
  })

  it('keeps enrollment visible when provider configuration is invalid and disables reset', async () => {
    vi.stubEnv('AUTH_ORGANIZATION_ID', '')
    const unavailable = { provider: 'unavailable' as const, canManage: false, currentStaffId: 'owner' }
    const views = await listPrincipalAuthViews(db, 'staff', ['target'], 'owner', unavailable)
    expect(views.get('target')).toEqual({ state: 'uncertain' })
  })

  it('retains the Staff enrollment marker when the app grant is missing and disables reset', async () => {
    await db.delete(iamGrants).where(eq(iamGrants.identityId, 'target-identity'))
    const managed = { provider: 'supabase' as const, canManage: true, currentStaffId: 'owner' }
    const views = await listPrincipalAuthViews(db, 'staff', ['target'], 'owner', managed)
    expect(views.get('target')).toEqual({ state: 'uncertain', identityId: 'target-identity', operationId: 'target-operation', canReset: false, email: 'target@example.test', emailVerified: false })
  })

  it('offers owner password assignment for an active Creator without email ownership proof', async () => {
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'creator-profile', creatorId: 'creator', username: 'creator', passwordHash: '!supabase-auth-managed!' })
    await db.insert(iamIdentities).values({ id: 'creator-identity', issuer, subject: '00000000-0000-4000-8000-000000000003', realm: 'creator', username: 'creator', email: 'creator@example.test', state: 'provisioned' })
    await db.insert(iamPrincipalMappings).values({ id: 'creator-mapping', organizationId: 'company', applicationId: 'affiliate', identityId: 'creator-identity', realm: 'creator', creatorProfileId: 'creator-profile' })
    const managed = { provider: 'supabase' as const, canManage: true, currentStaffId: 'owner' }
    const views = await listPrincipalAuthViews(db, 'creator', ['creator-profile'], 'owner', managed)
    expect(views.get('creator-profile')).toEqual({ state: 'provisioned', identityId: 'creator-identity', canReset: true, email: 'creator@example.test', emailVerified: false })
  })

  it('keeps enrollment visible but disables reset when admin configuration is unavailable', async () => {
    vi.stubEnv('SUPABASE_AUTH_ADMIN_KEY', '')
    const management = await getAccountManagement(db, 'owner')
    expect(management).toMatchObject({ provider: 'unavailable', canManage: false })
    const views = await listPrincipalAuthViews(db, 'staff', ['target'], 'owner', management)
    expect(views.get('target')).toEqual({ state: 'uncertain', identityId: 'target-identity', operationId: 'target-operation', canReset: false, email: 'target@example.test', emailVerified: false })
  })
})
