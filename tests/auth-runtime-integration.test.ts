import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { eq } from 'drizzle-orm'
import { requirePagePermissionWithToken, requireRoleWithToken } from '@/lib/api-auth-middleware'
import { AuthProviderError } from '@/lib/auth/supabase-client'
import { readOpaqueSession } from '@/lib/auth/session-store'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, teamMembers } from '@/db/schema'
import { loginStaff, loginCreator } from '@/lib/auth/login-service'
import { reserveLoginAttempt } from '@/lib/auth/rate-limit'
import { resolveStaffToken, logoutProviderSession } from '@/lib/auth/runtime'

const mocks = vi.hoisted(() => ({ password: vi.fn(), refresh: vi.fn(), user: vi.fn(), logout: vi.fn(), mfaStart: vi.fn() }))
vi.mock('@/lib/auth/supabase-client', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/auth/supabase-client')>(), createAuthProvider: () => mocks,
}))
const subject = '00000000-0000-4000-8000-000000000001'
let db: Awaited<ReturnType<typeof createTestDb>>
beforeEach(async () => {
  vi.clearAllMocks()
  vi.stubEnv('SESSION_SECRET', 'synthetic-test-secret')
  vi.stubEnv('CREDENTIALS_SECRET', 'synthetic-test-key')
  vi.stubEnv('AUTH_PROVIDER', 'supabase')
  vi.stubEnv('SUPABASE_AUTH_URL', 'https://auth.example.test')
  vi.stubEnv('SUPABASE_AUTH_PUBLIC_KEY', 'sb_publishable_test')
  vi.stubEnv('AUTH_ORGANIZATION_ID', 'company')
  vi.stubEnv('AUTH_APPLICATION_ID', 'affiliate')
  vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
  db = await createTestDb()
  await db.insert(teamMembers).values({ id: 'editor', name: 'Editor', username: 'editor', role: 'editor' })
  await db.insert(iamOrganizations).values({ id: 'company', name: 'Company' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(iamIdentities).values({ id: 'identity', issuer: 'https://auth.example.test/auth/v1', subject, realm: 'staff', username: 'editor', email: 'editor@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ identityId: 'identity', organizationId: 'company' })
  await db.insert(iamGrants).values({ identityId: 'identity', organizationId: 'company', applicationId: 'affiliate' })
  await db.insert(iamPrincipalMappings).values({ id: 'mapping', identityId: 'identity', organizationId: 'company', applicationId: 'affiliate', realm: 'staff', staffId: 'editor' })
  mocks.password.mockResolvedValue({ subject, accessToken: 'access', refreshToken: 'refresh', accessExpiresAt: new Date(Date.now() + 3600_000).toISOString(), email: 'editor@example.test', emailConfirmedAt: new Date().toISOString() })
  mocks.user.mockResolvedValue({ subject })
  mocks.logout.mockResolvedValue(undefined)
})

describe('runtime plus database integration with MOCKED provider', () => {
  it('logs in enrolled editor, resolves fresh permissions and logs out without reviving cookie', async () => {
    const result = await loginStaff(db, 'editor', 'synthetic-password')
    expect(result.status).toBe('authenticated')
    if (result.status !== 'authenticated') throw new Error('Expected authenticated')
    expect(result.token).toMatch(/^sb1_/)
    expect((await resolveStaffToken(db, result.token))?.role).toBe('editor')
    await logoutProviderSession(db, result.token, 'staff')
    expect(await resolveStaffToken(db, result.token)).toBeNull()
    expect(mocks.logout).toHaveBeenCalledExactlyOnceWith('access')
  })

  it('accepts verified-mapped email in the same staff realm without granting Creator access', async () => {
    const result = await loginStaff(db, ' Editor@Example.Test ', 'synthetic-password')
    expect(result.status).toBe('authenticated')
    expect(mocks.password).toHaveBeenCalledWith('editor@example.test', 'synthetic-password')
    expect(await loginCreator(db, 'editor@example.test', 'synthetic-password')).toEqual({ status: 'invalid_credentials' })
    expect(mocks.password).toHaveBeenCalledOnce()
  })

  it('shares one attempt bucket across Username and Email aliases', async () => {
    for (let attempt = 0; attempt < 8; attempt++) {
      expect(await reserveLoginAttempt(db, 'staff', attempt % 2 ? 'editor@example.test' : 'editor')).toBe(true)
    }
    expect(await reserveLoginAttempt(db, 'staff', 'EDITOR@EXAMPLE.TEST')).toBe(false)
    expect(await reserveLoginAttempt(db, 'staff', 'editor')).toBe(false)
  })

  it('never calls the provider for a pending email enrollment', async () => {
    await db.update(iamIdentities).set({ state: 'pending' }).where(eq(iamIdentities.id, 'identity'))
    expect((await loginStaff(db, 'editor@example.test', 'synthetic-password')).status).not.toBe('authenticated')
    expect(mocks.password).not.toHaveBeenCalled()
  })

  it('logs in an admin with password alone without creating an MFA challenge', async () => {
    await db.update(teamMembers).set({ role: 'admin' }).where(eq(teamMembers.id, 'editor'))
    mocks.password.mockResolvedValueOnce({ subject, accessToken: 'access', refreshToken: 'refresh',
      accessExpiresAt: new Date(Date.now() + 3600_000).toISOString(), assuranceLevel: 'aal1', email: 'editor@example.test', emailConfirmedAt: new Date().toISOString() })
    const result = await loginStaff(db, 'editor', 'synthetic-password')
    expect(result.status).toBe('authenticated')
    if (result.status !== 'authenticated') throw new Error('Expected password-only admin session')
    expect(mocks.mfaStart).not.toHaveBeenCalled()
    expect((await resolveStaffToken(db, result.token))?.role).toBe('admin')
    const gate = await requireRoleWithToken('admin', result.token, db)
    expect(gate.ok).toBe(true)
    expect((await readOpaqueSession(db, result.token, { realm: 'staff', issuer: 'https://auth.example.test/auth/v1', organizationId: 'company', applicationId: 'affiliate' }))?.envelope.assuranceLevel).toBe('aal1')
    await db.update(iamGrants).set({ active: false })
    expect(await resolveStaffToken(db, result.token)).toBeNull()
    expect((await requireRoleWithToken('admin', result.token, db)).ok).toBe(false)
  })

  it('rejects provider identity crossover and provider outage', async () => {
    mocks.password.mockResolvedValueOnce({ subject: 'wrong', accessToken: 'access', refreshToken: 'refresh', accessExpiresAt: new Date(Date.now() + 3600_000).toISOString() })
    expect(await loginStaff(db, 'editor', 'synthetic-password')).toEqual({ status: 'invalid_credentials' })
    mocks.password.mockRejectedValueOnce(new Error('provider outage'))
    expect(await loginStaff(db, 'editor', 'synthetic-password')).toEqual({ status: 'unavailable' })
  })

  it('coalesces concurrent session resolutions into one provider lookup and returns 503 instead of 401 on transient provider outage', async () => {
    const result = await loginStaff(db, 'editor', 'synthetic-password')
    if (result.status !== 'authenticated') throw new Error('Expected authenticated')
    mocks.user.mockClear()

    let releaseUser: (() => void) | undefined
    mocks.user.mockImplementationOnce(
      () => new Promise<{ subject: string }>((resolve) => { releaseUser = () => resolve({ subject }) }),
    )
    const concurrent = Promise.all(
      Array.from({ length: 8 }, () => requirePagePermissionWithToken('/creator-space', 'view', result.token, db)),
    )
    await vi.waitFor(() => expect(releaseUser).toBeDefined())
    releaseUser?.()
    const gates = await concurrent
    expect(gates.every((g) => g.ok)).toBe(true)
    expect(mocks.user).toHaveBeenCalledOnce()

    // Transient provider outage returns 503 (never 401 auto-logout), while invalid_credentials returns 401
    mocks.user.mockRejectedValueOnce(new AuthProviderError('unavailable'))
    const outageGate = await requirePagePermissionWithToken('/creator-space', 'view', result.token, db)
    expect(outageGate.ok).toBe(false)
    if (!outageGate.ok) expect(outageGate.response.status).toBe(503)

    mocks.user.mockRejectedValueOnce(new AuthProviderError('invalid_credentials'))
    const rejectedGate = await requirePagePermissionWithToken('/creator-space', 'view', result.token, db)
    expect(rejectedGate.ok).toBe(false)
    if (!rejectedGate.ok) expect(rejectedGate.response.status).toBe(401)
  })
})
