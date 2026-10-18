import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { iamApplications, iamAudit, iamIdentities, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { reconcileProvisioning } from '@/lib/auth/reconciliation'

async function fixture() {
  const db = await createTestDb()
  await db.insert(teamMembers).values({ id: 'owner', name: 'Owner', role: 'admin' })
  await db.insert(iamOrganizations).values({ id: 'org', name: 'Org' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(iamIdentities).values({ id: 'identity', issuer: 'https://auth.example.test/auth/v1', realm: 'staff', username: 'owner', email: 'owner@example.test', state: 'uncertain' })
  await db.insert(iamPrincipalMappings).values({ id: 'mapping', organizationId: 'org', applicationId: 'affiliate', identityId: 'identity', realm: 'staff', staffId: 'owner' })
  await db.insert(iamProvisionOperations).values({ id: 'operation', identityId: 'identity', createdByStaffId: 'owner', state: 'uncertain', emailOwnershipConfirmed: true })
  await db.insert(iamAudit).values({ id: 'proof', identityId: 'identity', actorStaffId: 'owner', action: 'owner_bootstrap_requested' })
  return db
}
const input = { operationId: 'operation', subject: '00000000-0000-4000-8000-000000000001', organizationId: 'org', applicationId: 'affiliate', issuer: 'https://auth.example.test/auth/v1', actorStaffId: 'owner', bootstrap: true }

describe('provisioning reconciliation', () => {
  it('accepts only known operation proof from privileged remote lookup', async () => {
    const db = await fixture()
    const lookup = vi.fn().mockResolvedValue({ subject: input.subject, email: 'owner@example.test', operationId: 'operation' })
    expect(await reconcileProvisioning(db, input, lookup)).toEqual({ state: 'provisioned' })
    expect((await db.select().from(iamIdentities))[0].subject).toBe(input.subject)
    expect(lookup).toHaveBeenCalledExactlyOnceWith(input.subject)
  })
  it('never adopts by email alone when operation proof does not match', async () => {
    const db = await fixture()
    const lookup = vi.fn().mockResolvedValue({ subject: input.subject, email: 'owner@example.test', operationId: 'another-operation' })
    await expect(reconcileProvisioning(db, input, lookup)).rejects.toThrow()
    expect((await db.select().from(iamIdentities))[0].state).toBe('uncertain')
  })
})
