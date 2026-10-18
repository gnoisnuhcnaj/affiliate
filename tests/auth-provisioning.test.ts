import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { provisionPrincipal, type ProvisionPrincipalInput } from '@/lib/auth/provisioning'

let db: Awaited<ReturnType<typeof createTestDb>>
const subject = '00000000-0000-4000-8000-000000000001'
const input: ProvisionPrincipalInput = { issuer: 'https://auth.example.test/auth/v1', organizationId: 'company', applicationId: 'affiliate',
  realm: 'staff', principalId: 'target', actorStaffId: 'admin', email: 'target@example.test', password: 'synthetic-password-only', emailOwnershipConfirmed: true }

beforeEach(async () => {
  db = await createTestDb()
  await db.insert(teamMembers).values([
    { id: 'admin', name: 'Admin', username: 'admin', role: 'admin' },
    { id: 'target', name: 'Target', username: 'target', role: 'editor' },
  ])
  await db.insert(iamOrganizations).values({ id: 'company', name: 'Company' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(iamIdentities).values({ id: 'admin-identity', issuer: input.issuer, subject: '00000000-0000-4000-8000-000000000002', realm: 'staff', username: 'admin', email: 'admin@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ identityId: 'admin-identity', organizationId: 'company', role: 'owner' })
  await db.insert(iamGrants).values({ identityId: 'admin-identity', organizationId: 'company', applicationId: 'affiliate' })
  await db.insert(iamPrincipalMappings).values({ id: 'admin-mapping', identityId: 'admin-identity', realm: 'staff', staffId: 'admin', organizationId: 'company', applicationId: 'affiliate' })
})

describe('explicit principal provisioning', () => {
  it('reserves local identity before remote call and commits mapping/grants with the known UUID', async () => {
    const remote = vi.fn().mockImplementation(async () => {
      const identity = (await db.select().from(iamIdentities).where(eq(iamIdentities.username, 'target')))[0]
      expect(identity.state).toBe('pending')
      expect(identity.subject).toBeNull()
      return { subject }
    })
    const result = await provisionPrincipal(db, input, remote)
    expect(result.state).toBe('provisioned')
    expect(remote).toHaveBeenCalledOnce()
    const identity = (await db.select().from(iamIdentities).where(eq(iamIdentities.username, 'target')))[0]
    expect(identity.subject).toBe(subject)
    expect(JSON.stringify(await db.select().from(iamProvisionOperations))).not.toContain(input.password)
    expect(await db.select().from(iamPrincipalMappings).where(eq(iamPrincipalMappings.staffId, 'target'))).toHaveLength(1)
  })

  it('persists uncertain state on timeout and never retries/adopts on repeated submit', async () => {
    const remote = vi.fn().mockRejectedValue(new Error('lost remote response'))
    expect((await provisionPrincipal(db, input, remote)).state).toBe('uncertain')
    await expect(provisionPrincipal(db, input, remote)).rejects.toThrow()
    expect(remote).toHaveBeenCalledOnce()
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.username, 'target')))[0].state).toBe('uncertain')
  })

  it('requires confirmed email ownership, a real valid email and an active local principal', async () => {
    const remote = vi.fn()
    for (const change of [{ emailOwnershipConfirmed: false }, { email: 'invalid' }, { principalId: 'missing' }]) {
      await expect(provisionPrincipal(db, { ...input, ...change }, remote)).rejects.toThrow()
    }
    expect(remote).not.toHaveBeenCalled()
  })

  it('does not give ordinary app admins company owner power', async () => {
    await db.update(iamMemberships).set({ role: 'member' })
    const remote = vi.fn()
    await expect(provisionPrincipal(db, input, remote)).rejects.toThrow()
    expect(remote).not.toHaveBeenCalled()
  })

  it('rejects crossrealm email conflicts before making a remote request', async () => {
    await db.insert(iamIdentities).values({ id: 'other', issuer: input.issuer, realm: 'creator', username: 'creator', email: input.email })
    const remote = vi.fn()
    await expect(provisionPrincipal(db, input, remote)).rejects.toThrow()
    expect(remote).not.toHaveBeenCalled()
  })
})
