import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { iamApplications, iamIdentities, iamOrganizations, iamPrincipalMappings, teamMembers } from '@/db/schema'
import { createSessionToken } from '@/lib/dashboard-auth'
import { resolveStaffToken, hasPrincipalEnrollment } from '@/lib/auth/runtime'

let db: Awaited<ReturnType<typeof createTestDb>>
beforeEach(async () => {
  vi.stubEnv('SESSION_SECRET', 'synthetic-session-key')
  vi.stubEnv('AUTH_PROVIDER', 'legacy')
  db = await createTestDb()
  await db.insert(teamMembers).values({ id: 'staff', name: 'Staff', username: 'staff', status: 'active', role: 'editor' })
})
async function enroll() {
  await db.insert(iamOrganizations).values({ id: 'company', name: 'Company' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(iamIdentities).values({ id: 'identity', issuer: 'https://auth.example.test/auth/v1', realm: 'staff', username: 'staff', email: 'staff@example.test', state: 'uncertain' })
  await db.insert(iamPrincipalMappings).values({ id: 'mapping', identityId: 'identity', realm: 'staff', staffId: 'staff', organizationId: 'company', applicationId: 'affiliate' })
}

describe('runtime no-downgrade boundary', () => {
  it('keeps valid never-enrolled legacy staff sessions working', async () => {
    expect((await resolveStaffToken(db, createSessionToken('staff')))?.id).toBe('staff')
    expect(await hasPrincipalEnrollment(db, 'staff', 'staff')).toBe(false)
  })
  it('blocks legacy HMAC sessions as soon as enrollment exists regardless of provider flag', async () => {
    await enroll()
    expect(await hasPrincipalEnrollment(db, 'staff', 'staff')).toBe(true)
    expect(await resolveStaffToken(db, createSessionToken('staff'))).toBeNull()
  })
  it('rejects malformed opaque tokens without falling back to legacy', async () => {
    expect(await resolveStaffToken(db, `sb1_${'a'.repeat(43)}`)).toBeNull()
  })
})
