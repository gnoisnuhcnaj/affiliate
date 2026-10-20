import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { provisionNewPrincipal, type ProvisionPrincipalInput } from '@/lib/auth/provisioning'

let db: Awaited<ReturnType<typeof createTestDb>>
const subject = '00000000-0000-4000-8000-000000000001'
const input: ProvisionPrincipalInput = { issuer: 'https://auth.example.test/auth/v1', organizationId: 'company', applicationId: 'affiliate',
  realm: 'staff', principalId: 'target', username: 'target', actorStaffId: 'admin', email: 'target@example.test', password: 'synthetic-password-only', emailOwnershipConfirmed: true }

const provision = (connection: typeof db, request: ProvisionPrincipalInput, remote: Parameters<typeof provisionNewPrincipal>[2]) =>
  provisionNewPrincipal(connection, request, remote, async tx => {
    await tx.insert(teamMembers).values({ id: request.principalId, name: 'Target', username: request.username, role: 'editor', passwordHash: null })
    return request.username!
  })

beforeEach(async () => {
  db = await createTestDb()
  await db.insert(teamMembers).values([
    { id: 'admin', name: 'Admin', username: 'admin', role: 'admin' },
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
    const result = await provision(db, input, remote)
    expect(result.state).toBe('provisioned')
    expect(remote).toHaveBeenCalledOnce()
    const identity = (await db.select().from(iamIdentities).where(eq(iamIdentities.username, 'target')))[0]
    expect(identity.subject).toBe(subject)
    expect(JSON.stringify(await db.select().from(iamProvisionOperations))).not.toContain(input.password)
    expect(await db.select().from(iamPrincipalMappings).where(eq(iamPrincipalMappings.staffId, 'target'))).toHaveLength(1)
  })

  it('keeps the reservation uncertain when the local principal becomes inactive during provider I/O', async () => {
    const remote = vi.fn().mockImplementation(async () => {
      await db.update(teamMembers).set({ status: 'inactive' }).where(eq(teamMembers.id, 'target'))
      return { subject }
    })
    const result = await provision(db, input, remote)
    expect(result.state).toBe('uncertain')
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.username, 'target')))[0]).toMatchObject({ state: 'uncertain', subject: null })
    expect((await db.select().from(iamProvisionOperations))[0].remoteSubject).toBe(subject)
    expect(await db.select().from(iamMemberships).where(eq(iamMemberships.identityId, result.identityId))).toHaveLength(0)
  })

  it('persists uncertain state on timeout and never retries/adopts on repeated submit', async () => {
    const remote = vi.fn().mockRejectedValue(new Error('lost remote response'))
    expect((await provision(db, input, remote)).state).toBe('uncertain')
    await expect(provision(db, input, remote)).rejects.toThrow()
    expect(remote).toHaveBeenCalledOnce()
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.username, 'target')))[0].state).toBe('uncertain')
  })

  it('requires confirmed email ownership, a real valid email and an active local principal', async () => {
    const remote = vi.fn()
    for (const change of [{ emailOwnershipConfirmed: false }, { email: 'invalid' }, { username: '' }]) {
      await expect(provision(db, { ...input, ...change }, remote)).rejects.toThrow()
    }
    expect(remote).not.toHaveBeenCalled()
  })

  it('does not give ordinary app admins company owner power', async () => {
    await db.update(iamMemberships).set({ role: 'member' })
    const remote = vi.fn()
    await expect(provision(db, input, remote)).rejects.toThrow()
    expect(remote).not.toHaveBeenCalled()
  })

  it('rejects crossrealm email conflicts before making a remote request', async () => {
    await db.insert(iamIdentities).values({ id: 'other', issuer: input.issuer, realm: 'creator', username: 'creator', email: input.email })
    const remote = vi.fn()
    await expect(provision(db, input, remote)).rejects.toThrow()
    expect(remote).not.toHaveBeenCalled()
  })
})
