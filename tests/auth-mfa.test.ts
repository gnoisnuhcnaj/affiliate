import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { eq } from 'drizzle-orm'
import { iamApplications, iamGrants, iamIdentities, iamLoginChallenges, iamMemberships, iamOrganizations, iamPrincipalMappings, iamSessions, teamMembers } from '@/db/schema'
import { beginMfaLogin, finishMfaLogin } from '@/lib/auth/mfa'

let db: Awaited<ReturnType<typeof createTestDb>>
const subject = '00000000-0000-4000-8000-000000000001'
const scope = { issuer: 'https://auth.example.test/auth/v1', organizationId: 'org', applicationId: 'affiliate', realm: 'staff' as const }
const tokens = { accessToken: 'synthetic-access', refreshToken: 'synthetic-refresh', accessExpiresAt: new Date(Date.now() + 3600_000).toISOString() }
beforeEach(async () => {
  vi.stubEnv('CREDENTIALS_SECRET', 'synthetic-only-key')
  db = await createTestDb()
  await db.insert(teamMembers).values({ id: 'admin', name: 'Admin', role: 'admin' })
  await db.insert(iamOrganizations).values({ id: 'org', name: 'Org' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(iamIdentities).values({ id: 'identity', issuer: scope.issuer, subject, realm: 'staff', username: 'admin', email: 'admin@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ identityId: 'identity', organizationId: 'org', role: 'owner' })
  await db.insert(iamGrants).values({ identityId: 'identity', organizationId: 'org', applicationId: 'affiliate' })
  await db.insert(iamPrincipalMappings).values({ id: 'mapping', identityId: 'identity', organizationId: 'org', applicationId: 'affiliate', realm: 'staff', staffId: 'admin' })
})

describe('privileged MFA login boundary', () => {
  it('stores a short-lived encrypted challenge without issuing app session', async () => {
    const result = await beginMfaLogin(db, { mappingId: 'mapping', identityRevision: 1, tokens, factorId: 'factor', challengeId: 'challenge' })
    expect(result.challengeToken).toMatch(/^mfa1_/)
    expect(await db.select().from(iamSessions)).toEqual([])
    expect(JSON.stringify(await db.select().from(iamLoginChallenges))).not.toContain(tokens.refreshToken)
  })

  it('issues app session only after provider verification and consumes challenge exactly once', async () => {
    const started = await beginMfaLogin(db, { mappingId: 'mapping', identityRevision: 1, tokens, factorId: 'factor', challengeId: 'challenge' })
    const verify = vi.fn().mockResolvedValue({ ...tokens, subject, assuranceLevel: 'aal2' })
    const session = await finishMfaLogin(db, started.challengeToken, '123456', scope, verify)
    expect(session?.token).toMatch(/^sb1_/)
    expect(verify).toHaveBeenCalledWith(tokens, 'factor', 'challenge', '123456')
    expect(await finishMfaLogin(db, started.challengeToken, '123456', scope, verify)).toBeNull()
    expect(verify).toHaveBeenCalledOnce()
  })

  it('never issues an app session if access is revoked while provider verification is pending', async () => {
    const started = await beginMfaLogin(db, { mappingId: 'mapping', identityRevision: 1, tokens, factorId: 'factor', challengeId: 'challenge' })
    const verify = vi.fn().mockImplementation(async () => {
      await db.update(iamGrants).set({ active: false }).where(eq(iamGrants.identityId, 'identity'))
      return { ...tokens, subject, assuranceLevel: 'aal2' as const }
    })
    expect(await finishMfaLogin(db, started.challengeToken, '123456', scope, verify)).toBeNull()
    expect(await db.select().from(iamSessions)).toEqual([])
  })

  it('allows only one provider verification across concurrent challenge submissions', async () => {
    const started = await beginMfaLogin(db, { mappingId: 'mapping', identityRevision: 1, tokens, factorId: 'factor', challengeId: 'challenge' })
    const verify = vi.fn().mockResolvedValue({ ...tokens, subject, assuranceLevel: 'aal2' })
    const results = await Promise.all([
      finishMfaLogin(db, started.challengeToken, '123456', scope, verify),
      finishMfaLogin(db, started.challengeToken, '123456', scope, verify),
    ])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(verify).toHaveBeenCalledOnce()
    expect(await db.select().from(iamSessions)).toHaveLength(1)
  })

  it('rejects an expired challenge before contacting the provider', async () => {
    const started = await beginMfaLogin(db, { mappingId: 'mapping', identityRevision: 1, tokens, factorId: 'factor', challengeId: 'challenge' })
    await db.update(iamLoginChallenges).set({ expiresAt: new Date(0).toISOString() })
    const verify = vi.fn()
    expect(await finishMfaLogin(db, started.challengeToken, '123456', scope, verify)).toBeNull()
    expect(verify).not.toHaveBeenCalled()
  })

  it('never issues session for wrong scope, bad code or mismatched remote identity', async () => {
    const started = await beginMfaLogin(db, { mappingId: 'mapping', identityRevision: 1, tokens, factorId: 'factor', challengeId: 'challenge' })
    const verify = vi.fn().mockResolvedValue({ ...tokens, subject: 'wrong' })
    expect(await finishMfaLogin(db, started.challengeToken, 'invalid', scope, verify)).toBeNull()
    expect(verify).not.toHaveBeenCalled()
    expect(await finishMfaLogin(db, started.challengeToken, '123456', { ...scope, applicationId: 'wrong' }, verify)).toBeNull()
    expect(verify).not.toHaveBeenCalled()
    expect(await finishMfaLogin(db, started.challengeToken, '123456', scope, verify)).toBeNull()
    expect(await db.select().from(iamSessions)).toEqual([])
  })
})
