import { beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, teamMembers } from '@/db/schema'
import { resolveStaffApplicationAccess, findPrincipalEnrollment } from '@/lib/auth/identity-store'

let db: Awaited<ReturnType<typeof createTestDb>>
const issuer = 'https://auth.example.test/auth/v1'
const identityId = 'identity-1'
const subject = '00000000-0000-4000-8000-000000000001'

async function seed() {
  await db.insert(teamMembers).values({ id: 'member-1', name: 'Test staff', type: 'human', status: 'active' })
  await db.insert(iamOrganizations).values({ id: 'org-1', name: 'Test company' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(iamIdentities).values({ id: identityId, issuer, subject, realm: 'staff', username: 'staff-one', email: 'staff@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ organizationId: 'org-1', identityId, role: 'owner' })
  await db.insert(iamGrants).values({ organizationId: 'org-1', applicationId: 'affiliate', identityId })
  await db.insert(iamPrincipalMappings).values({ id: 'mapping-1', organizationId: 'org-1', applicationId: 'affiliate', identityId, realm: 'staff', staffId: 'member-1' })
}

beforeEach(async () => { db = await createTestDb() })

describe('persistent IAM identity store', () => {
  it('starts empty and never enrolls existing staff automatically', async () => {
    await db.insert(teamMembers).values({ id: 'legacy', name: 'Legacy' })
    expect(await findPrincipalEnrollment(db, { organizationId: 'org-1', applicationId: 'affiliate', realm: 'staff', principalId: 'legacy' })).toBeNull()
    expect(await db.select().from(iamIdentities)).toEqual([])
  })

  it('resolves a unique provisioned identity through company membership, grant and live local staff', async () => {
    await seed()
    const result = await resolveStaffApplicationAccess(db, { issuer, subject, organizationId: 'org-1', applicationId: 'affiliate' })
    expect(result).toEqual({ status: 'authorized', context: { identityId: subject, organizationId: 'org-1', applicationId: 'affiliate', principalId: 'member-1' } })
    const enrollment = await findPrincipalEnrollment(db, { organizationId: 'org-1', applicationId: 'affiliate', realm: 'staff', principalId: 'member-1' })
    expect(enrollment?.identity.id).toBe(identityId)
  })

  it('shares one identity across app grants without sharing local roles', async () => {
    await seed()
    await db.insert(teamMembers).values({ id: 'konveksi-staff', name: 'Same staff', role: 'viewer' })
    await db.insert(iamApplications).values({ id: 'konveksi', name: 'Konveksi' })
    await db.insert(iamGrants).values({ organizationId: 'org-1', applicationId: 'konveksi', identityId })
    await db.insert(iamPrincipalMappings).values({ id: 'konveksi-mapping', organizationId: 'org-1', applicationId: 'konveksi', identityId, realm: 'staff', staffId: 'konveksi-staff' })
    expect(await resolveStaffApplicationAccess(db, { issuer, subject, organizationId: 'org-1', applicationId: 'konveksi' })).toEqual({
      status: 'authorized', context: { identityId: subject, organizationId: 'org-1', applicationId: 'konveksi', principalId: 'konveksi-staff' },
    })
    expect(await db.select().from(iamIdentities)).toHaveLength(1)
  })

  it('denies wrong issuer, subject, company or application', async () => {
    await seed()
    for (const change of [{ issuer: 'https://other.example.test/auth/v1' }, { subject: '00000000-0000-4000-8000-000000000002' }, { organizationId: 'org-2' }, { applicationId: 'konveksi' }]) {
      expect(await resolveStaffApplicationAccess(db, { issuer, subject, organizationId: 'org-1', applicationId: 'affiliate', ...change })).toEqual({ status: 'denied' })
    }
  })

  it('rechecks local archive and app revocation without caching', async () => {
    await seed()
    const input = { issuer, subject, organizationId: 'org-1', applicationId: 'affiliate' }
    await db.update(teamMembers).set({ status: 'inactive' }).where(eq(teamMembers.id, 'member-1'))
    expect(await resolveStaffApplicationAccess(db, input)).toEqual({ status: 'denied' })
    await db.update(teamMembers).set({ status: 'active' }).where(eq(teamMembers.id, 'member-1'))
    await db.update(iamGrants).set({ active: false })
    expect(await resolveStaffApplicationAccess(db, input)).toEqual({ status: 'denied' })
  })

  it('enforces email/subject uniqueness across realms and explicit mapping realm', async () => {
    await seed()
    await expect(db.insert(iamIdentities).values({ id: 'identity-2', issuer, subject, realm: 'creator', username: 'creator-one', email: 'creator@example.test', state: 'provisioned' })).rejects.toThrow()
    await expect(db.insert(iamIdentities).values({ id: 'identity-3', issuer, realm: 'creator', username: 'creator-two', email: 'staff@example.test', state: 'pending' })).rejects.toThrow()
    await expect(db.insert(iamPrincipalMappings).values({ id: 'invalid', organizationId: 'org-1', applicationId: 'affiliate', identityId, realm: 'creator', staffId: 'member-1' })).rejects.toThrow()
  })

  it('requires subject for provisioned identity and normalized username/email', async () => {
    for (const values of [
      { state: 'provisioned', username: 'valid', email: 'valid@example.test' },
      { state: 'pending', username: ' Mixed ', email: 'valid@example.test' },
      { state: 'pending', username: 'valid', email: 'Mixed@example.test' },
    ]) await expect(db.insert(iamIdentities).values({ id: 'bad', issuer, realm: 'staff', ...values })).rejects.toThrow()
  })

  it('retains pending enrollment as a durable no-legacy-fallback marker', async () => {
    await seed()
    await db.update(iamIdentities).set({ state: 'uncertain' }).where(eq(iamIdentities.id, identityId))
    const marker = await findPrincipalEnrollment(db, { organizationId: 'org-1', applicationId: 'affiliate', realm: 'staff', principalId: 'member-1' })
    expect(marker?.identity.state).toBe('uncertain')
    expect(await resolveStaffApplicationAccess(db, { issuer, subject, organizationId: 'org-1', applicationId: 'affiliate' })).toEqual({ status: 'denied' })
  })
})
