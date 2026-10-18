import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { iamApplications, iamIdentities, iamOrganizations, iamPrincipalMappings, teamMembers } from '@/db/schema'
import { hashPassword } from '@/lib/staff-auth'
import { loginStaff } from '@/lib/auth/login-service'

let db: Awaited<ReturnType<typeof createTestDb>>
beforeEach(async () => {
  vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
  vi.stubEnv('AUTH_PROVIDER', 'legacy')
  db = await createTestDb()
  await db.insert(teamMembers).values({ id: 'staff', name: 'Staff', username: 'staff', passwordHash: hashPassword('synthetic-password'), role: 'editor' })
})

describe('staff login orchestration', () => {
  it('issues existing HMAC only for a never-enrolled active staff', async () => {
    const result = await loginStaff(db, ' Staff ', 'synthetic-password')
    expect(result.status).toBe('authenticated')
    if (result.status === 'authenticated') expect(result.token).toMatch(/^staff\./)
    expect(await loginStaff(db, 'staff', 'wrong')).toEqual({ status: 'invalid_credentials' })
  })

  it('never uses scrypt for pending or uncertain enrollment even if AUTH_PROVIDER is legacy', async () => {
    await db.insert(iamOrganizations).values({ id: 'company', name: 'Company' })
    await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
    await db.insert(iamIdentities).values({ id: 'identity', issuer: 'https://auth.example.test/auth/v1', realm: 'staff', username: 'staff', email: 'staff@example.test', state: 'uncertain' })
    await db.insert(iamPrincipalMappings).values({ id: 'mapping', organizationId: 'company', applicationId: 'affiliate', identityId: 'identity', realm: 'staff', staffId: 'staff' })
    expect(await loginStaff(db, 'staff', 'synthetic-password')).toEqual({ status: 'unavailable' })
  })

  it('rejects oversized credentials without resolving or hashing passwords', async () => {
    expect(await loginStaff(db, 'staff', 'x'.repeat(1025))).toEqual({ status: 'invalid_credentials' })
  })
})
