import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { createFirstSupabaseOwner, initialOwnerAvailable } from '@/lib/auth/bootstrap-owner'
import { reconcileProvisioning } from '@/lib/auth/reconciliation'

let db: Awaited<ReturnType<typeof createTestDb>>
const config = { provider: 'supabase' as const, url: 'https://auth.example.test', issuer: 'https://auth.example.test/auth/v1', publicKey: 'sb_publishable_test', organizationId: 'company', applicationId: 'affiliate', appOrigin: 'https://affiliate.example.test' }
const input = { name: 'First Owner', username: ' Owner ', email: 'owner@example.test', password: 'synthetic-owner-password', emailOwnershipConfirmed: true }
const subject = '00000000-0000-4000-8000-000000000001'
beforeEach(async () => { db = await createTestDb() })

describe('fresh Supabase owner setup', () => {
  it('reserves an inert staff identity before provisioning and activates it without a local password', async () => {
    expect(await initialOwnerAvailable(db)).toBe(true)
    const remote = vi.fn().mockImplementation(async () => {
      const staff = (await db.select().from(teamMembers))[0]
      expect(staff.status).toBe('inactive')
      expect(staff.passwordHash).toBeNull()
      expect(staff.username).toBe('owner')
      expect((await db.select().from(iamIdentities))[0].state).toBe('pending')
      expect(await initialOwnerAvailable(db)).toBe(false)
      return { subject }
    })
    const result = await createFirstSupabaseOwner(db, config, input, remote)
    expect(result.state).toBe('provisioned')
    expect(result.staffId).toBe((await db.select().from(teamMembers))[0].id)
    expect((await db.select().from(teamMembers))[0]).toMatchObject({ status: 'active', role: 'admin', passwordHash: null })
    expect((await db.select().from(iamMemberships))[0].role).toBe('owner')
    expect(remote).toHaveBeenCalledOnce()
  })

  it('refuses existing staff or company data before sending a remote request', async () => {
    const remote = vi.fn()
    await db.insert(teamMembers).values({ id: 'legacy', name: 'Legacy' })
    await expect(createFirstSupabaseOwner(db, config, input, remote)).rejects.toThrow()
    expect(remote).not.toHaveBeenCalled()
    db = await createTestDb()
    await db.insert(iamOrganizations).values({ id: 'other-project-company', name: 'Other company' })
    await expect(createFirstSupabaseOwner(db, config, input, remote)).rejects.toThrow()
    expect(remote).not.toHaveBeenCalled()
  })

  it('allows only one reservation on concurrent submissions', async () => {
    const remote = vi.fn().mockResolvedValue({ subject })
    const results = await Promise.allSettled([
      createFirstSupabaseOwner(db, config, input, remote),
      createFirstSupabaseOwner(db, config, { ...input, username: 'other', email: 'other@example.test' }, remote),
    ])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(remote).toHaveBeenCalledOnce()
    expect(await db.select().from(teamMembers)).toHaveLength(1)
  })

  it('keeps an ambiguous outcome inert and refuses blind retry', async () => {
    const remote = vi.fn().mockRejectedValue(new Error('lost response'))
    const result = await createFirstSupabaseOwner(db, config, input, remote)
    expect(result.state).toBe('uncertain')
    expect((await db.select().from(teamMembers))[0]).toMatchObject({ status: 'inactive', passwordHash: null })
    expect((await db.select().from(iamProvisionOperations))[0].state).toBe('uncertain')
    await expect(createFirstSupabaseOwner(db, config, input, remote)).rejects.toThrow()
    expect(remote).toHaveBeenCalledOnce()
    expect(JSON.stringify(await db.select().from(iamIdentities))).not.toContain(input.password)
  })

  it('reconciles only the exact inactive fresh-owner reservation with server-written proof', async () => {
    const pending = await createFirstSupabaseOwner(db, config, input, vi.fn().mockRejectedValue(new Error('timeout')))
    await expect(reconcileProvisioning(db, { ...config, operationId: pending.operationId, subject, actorStaffId: pending.staffId, bootstrap: true },
      vi.fn().mockResolvedValue({ subject, email: input.email, operationId: 'wrong' }))).rejects.toThrow()
    expect((await db.select().from(teamMembers))[0].status).toBe('inactive')
    expect(await reconcileProvisioning(db, { ...config, operationId: pending.operationId, subject, actorStaffId: pending.staffId, bootstrap: true },
      vi.fn().mockResolvedValue({ subject, email: input.email, operationId: pending.operationId }))).toEqual({ state: 'provisioned' })
    expect((await db.select().from(teamMembers))[0]).toMatchObject({ status: 'active', passwordHash: null })
    expect((await db.select().from(iamPrincipalMappings))[0].staffId).toBe(pending.staffId)
  })

  it.each([{ username: 'invalid/name' }, { name: '' }, { email: 'not-email' }, { emailOwnershipConfirmed: false }, { password: 'short' }])('validates fresh fields before any reservation: %j', async change => {
    const remote = vi.fn()
    await expect(createFirstSupabaseOwner(db, config, { ...input, ...change }, remote)).rejects.toThrow()
    expect(remote).not.toHaveBeenCalled()
    expect(await db.select().from(teamMembers)).toEqual([])
  })
})
