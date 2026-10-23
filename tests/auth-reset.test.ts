import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, teamMembers } from '@/db/schema'
import { resetEnrolledPassword } from '@/lib/auth/reset'

let db: Awaited<ReturnType<typeof createTestDb>>
const scope = { issuer: 'https://auth.example.test/auth/v1', organizationId: 'company', applicationId: 'affiliate' }
const subject = '00000000-0000-4000-8000-000000000001'
beforeEach(async () => {
  db = await createTestDb()
  await db.insert(teamMembers).values([{ id: 'admin', name: 'Admin', role: 'admin' }, { id: 'target', name: 'Target', role: 'editor' }])
  await db.insert(iamOrganizations).values({ id: 'company', name: 'Company' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  for (const [id, staffId, role] of [['owner', 'admin', 'owner'], ['target-identity', 'target', 'member']]) {
    await db.insert(iamIdentities).values({ id, issuer: scope.issuer, subject: staffId === 'admin' ? '00000000-0000-4000-8000-000000000002' : subject, realm: 'staff', username: staffId, email: `${staffId}@example.test`, state: 'provisioned' })
    await db.insert(iamMemberships).values({ organizationId: 'company', identityId: id, role })
    await db.insert(iamGrants).values({ organizationId: 'company', applicationId: 'affiliate', identityId: id })
    await db.insert(iamPrincipalMappings).values({ id: `${id}-mapping`, organizationId: 'company', applicationId: 'affiliate', identityId: id, realm: 'staff', staffId })
  }
})

describe('enrolled password reset', () => {
  it('accepts six characters without email ownership proof and rejects invalid/archived targets before provider work', async () => {
    const remote = vi.fn().mockResolvedValue(undefined)
    await expect(resetEnrolledPassword(db, { ...scope, actorStaffId: 'admin', realm: 'staff', principalId: 'target', password: 'abcde' }, remote)).rejects.toThrow(/Password/)
    expect(remote).not.toHaveBeenCalled()
    expect(await resetEnrolledPassword(db, { ...scope, actorStaffId: 'admin', realm: 'staff', principalId: 'target', password: 'abcdef' }, remote)).toEqual({ state: 'provisioned' })
    expect(remote).toHaveBeenCalledWith(subject, 'abcdef')
    remote.mockClear()
    await db.update(teamMembers).set({ status: 'inactive' }).where(eq(teamMembers.id, 'target'))
    await expect(resetEnrolledPassword(db, { ...scope, actorStaffId: 'admin', realm: 'staff', principalId: 'target', password: 'abcdef' }, remote)).rejects.toThrow(/tidak aktif/)
    expect(remote).not.toHaveBeenCalled()
  })

  it('increments identity revision before remote reset and preserves block on uncertainty', async () => {
    const remote = vi.fn().mockImplementation(async () => {
      const identity = (await db.select().from(iamIdentities).where(eq(iamIdentities.id, 'target-identity')))[0]
      expect(identity.revision).toBe(2)
      expect(identity.state).toBe('pending')
      throw new Error('lost response')
    })
    expect(await resetEnrolledPassword(db, { ...scope, actorStaffId: 'admin', realm: 'staff', principalId: 'target', password: 'synthetic-new-password' }, remote)).toEqual({ state: 'uncertain' })
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.id, 'target-identity')))[0].state).toBe('uncertain')
    expect(remote).toHaveBeenCalledExactlyOnceWith(subject, 'synthetic-new-password')
  })

  it('allows an explicit owner reset of a known UUID after an uncertain reset, never account creation', async () => {
    await resetEnrolledPassword(db, { ...scope, actorStaffId: 'admin', realm: 'staff', principalId: 'target', password: 'synthetic-first-password' }, vi.fn().mockRejectedValue(new Error('timeout')))
    const remote = vi.fn().mockResolvedValue(undefined)
    expect(await resetEnrolledPassword(db, { ...scope, actorStaffId: 'admin', realm: 'staff', principalId: 'target', password: 'synthetic-second-password' }, remote)).toEqual({ state: 'provisioned' })
    expect(remote).toHaveBeenCalledExactlyOnceWith(subject, 'synthetic-second-password')
  })

  it('prevents self-reset from stranding the owner without a tested operator recovery flow', async () => {
    await expect(resetEnrolledPassword(db, { ...scope, actorStaffId: 'admin', realm: 'staff', principalId: 'admin', password: 'synthetic-new-password' }, vi.fn())).rejects.toThrow(/pemulihan/)
  })

  it('restores provisioned only after successful provider response', async () => {
    const remote = vi.fn().mockResolvedValue(undefined)
    expect(await resetEnrolledPassword(db, { ...scope, actorStaffId: 'admin', realm: 'staff', principalId: 'target', password: 'synthetic-new-password' }, remote)).toEqual({ state: 'provisioned' })
  })
})
