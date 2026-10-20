import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { reconcileProvisioning } from '@/lib/auth/reconciliation'

async function fixture() {
  const db = await createTestDb()
  await db.insert(teamMembers).values([{ id: 'owner', name: 'Owner', role: 'admin' }, { id: 'editor', name: 'Editor', role: 'editor', username: 'editor' }])
  await db.insert(iamOrganizations).values({ id: 'org', name: 'Org' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(iamIdentities).values({ id: 'identity', issuer: 'https://auth.example.test/auth/v1', realm: 'staff', username: 'editor', email: 'editor@example.test', state: 'uncertain' })
  await db.insert(iamPrincipalMappings).values({ id: 'mapping', organizationId: 'org', applicationId: 'affiliate', identityId: 'identity', realm: 'staff', staffId: 'editor' })
  await db.insert(iamProvisionOperations).values({ id: 'operation', identityId: 'identity', createdByStaffId: 'owner', state: 'uncertain', emailOwnershipConfirmed: true })
  await db.insert(iamIdentities).values({ id: 'owner-identity', issuer: 'https://auth.example.test/auth/v1', subject: '00000000-0000-4000-8000-000000000002', realm: 'staff', username: 'owner', email: 'company-owner@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ organizationId: 'org', identityId: 'owner-identity', role: 'owner' })
  await db.insert(iamGrants).values({ organizationId: 'org', applicationId: 'affiliate', identityId: 'owner-identity' })
  await db.insert(iamPrincipalMappings).values({ id: 'owner-mapping', organizationId: 'org', applicationId: 'affiliate', identityId: 'owner-identity', realm: 'staff', staffId: 'owner' })
  return db
}
const input = { operationId: 'operation', subject: '00000000-0000-4000-8000-000000000001', organizationId: 'org', applicationId: 'affiliate', issuer: 'https://auth.example.test/auth/v1', actorStaffId: 'owner' }

describe('provisioning reconciliation', () => {
  it('accepts only known operation proof from privileged remote lookup', async () => {
    const db = await fixture()
    const lookup = vi.fn().mockResolvedValue({ subject: input.subject, email: 'editor@example.test', operationId: 'operation' })
    expect(await reconcileProvisioning(db, input, lookup)).toEqual({ state: 'provisioned' })
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.id, 'identity')))[0].subject).toBe(input.subject)
    expect(lookup).toHaveBeenCalledExactlyOnceWith(input.subject)
  })
  it('does not finalize an account archived during remote proof lookup', async () => {
    const db = await fixture()
    const lookup = vi.fn().mockImplementation(async () => {
      await db.update(teamMembers).set({ status: 'inactive' }).where(eq(teamMembers.id, 'editor'))
      return { subject: input.subject, email: 'editor@example.test', operationId: 'operation' }
    })
    await expect(reconcileProvisioning(db, input, lookup)).rejects.toThrow()
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.id, 'identity')))[0].state).toBe('uncertain')
    expect(await db.select().from(iamGrants).where(eq(iamGrants.identityId, 'identity'))).toHaveLength(0)
  })
  it('never adopts by email alone when operation proof does not match', async () => {
    const db = await fixture()
    const lookup = vi.fn().mockResolvedValue({ subject: input.subject, email: 'editor@example.test', operationId: 'another-operation' })
    await expect(reconcileProvisioning(db, input, lookup)).rejects.toThrow()
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.id, 'identity')))[0].state).toBe('uncertain')
  })
})
