import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { iamMemberships, iamOrganizations, teamMembers } from '@/db/schema'
import { bootstrapCompanyOwner } from '@/lib/auth/bootstrap-owner'

let db: Awaited<ReturnType<typeof createTestDb>>
const config = { provider: 'supabase' as const, url: 'https://auth.example.test', issuer: 'https://auth.example.test/auth/v1', publicKey: 'sb_publishable_test', organizationId: 'company', applicationId: 'affiliate', appOrigin: 'https://affiliate.example.test' }
const input = { staffId: 'admin', email: 'admin@example.test', password: 'synthetic-owner-password', emailOwnershipConfirmed: true }
beforeEach(async () => {
  db = await createTestDb()
  await db.insert(teamMembers).values({ id: 'admin', name: 'Admin', role: 'admin', username: 'admin' })
})
describe('one-time company owner bootstrap', () => {
  it('creates exactly one explicitly owned organization and never auto-adopts a retry', async () => {
    const remote = vi.fn().mockResolvedValue({ subject: '00000000-0000-4000-8000-000000000001' })
    expect((await bootstrapCompanyOwner(db, config, input, remote)).state).toBe('provisioned')
    expect((await db.select().from(iamMemberships))[0].role).toBe('owner')
    await expect(bootstrapCompanyOwner(db, config, input, remote)).rejects.toThrow()
    expect(remote).toHaveBeenCalledOnce()
  })
  it('keeps an uncertain reservation on remote timeout instead of silently reusing it', async () => {
    const remote = vi.fn().mockRejectedValue(new Error('lost response'))
    expect((await bootstrapCompanyOwner(db, config, input, remote)).state).toBe('uncertain')
    expect(await db.select().from(iamOrganizations)).toHaveLength(1)
    expect(await db.select().from(iamMemberships)).toHaveLength(0)
    await expect(bootstrapCompanyOwner(db, config, input, remote)).rejects.toThrow()
    expect(remote).toHaveBeenCalledOnce()
  })
})
