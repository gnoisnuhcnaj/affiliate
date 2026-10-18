import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { eq } from 'drizzle-orm'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, teamMembers } from '@/db/schema'
import { createOpaqueSession, readOpaqueSession } from '@/lib/auth/session-store'
import { updateTeamMember, archiveTeamMember } from '@/lib/api-team'

async function fixture() {
  vi.stubEnv('CREDENTIALS_SECRET', 'synthetic-test-key')
  const db = await createTestDb()
  await db.insert(teamMembers).values({ id: 'staff', name: 'Staff', username: 'staff', role: 'editor' })
  await db.insert(iamOrganizations).values({ id: 'org', name: 'Org' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(iamIdentities).values({ id: 'identity', issuer: 'https://auth.example.test/auth/v1', subject: '00000000-0000-4000-8000-000000000001', realm: 'staff', username: 'staff', email: 'staff@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ organizationId: 'org', identityId: 'identity' })
  await db.insert(iamGrants).values({ organizationId: 'org', applicationId: 'affiliate', identityId: 'identity' })
  await db.insert(iamPrincipalMappings).values({ id: 'mapping', organizationId: 'org', applicationId: 'affiliate', identityId: 'identity', realm: 'staff', staffId: 'staff' })
  const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, accessToken: 'access', refreshToken: 'refresh', accessExpiresAt: new Date(Date.now() + 3600_000).toISOString() })
  return { db, session }
}
const scope = { issuer: 'https://auth.example.test/auth/v1', organizationId: 'org', applicationId: 'affiliate', realm: 'staff' as const }

describe('local profile changes cannot bypass central Auth', () => {
  it('permanently revokes session on archive even after profile is reactivated', async () => {
    const { db, session } = await fixture()
    await archiveTeamMember(db, 'staff')
    await updateTeamMember(db, 'staff', { status: 'active' })
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
  })
  it('does not resurrect session after a database grant is revoked and restored', async () => {
    const { db, session } = await fixture()
    await db.update(iamGrants).set({ active: false }).where(eq(iamGrants.identityId, 'identity'))
    await db.update(iamGrants).set({ active: true }).where(eq(iamGrants.identityId, 'identity'))
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
  })
  it('does not resurrect session after deleting and recreating an application grant', async () => {
    const { db, session } = await fixture()
    await db.delete(iamGrants).where(eq(iamGrants.identityId, 'identity'))
    await db.insert(iamGrants).values({ organizationId: 'org', applicationId: 'affiliate', identityId: 'identity' })
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
  })
  it('rejects local credential reset/rename for enrolled principal', async () => {
    const { db } = await fixture()
    await expect(updateTeamMember(db, 'staff', { passwordHash: 'replacement' })).rejects.toThrow(/Auth pusat/)
    await expect(updateTeamMember(db, 'staff', { username: 'renamed' })).rejects.toThrow(/Auth pusat/)
    await expect(updateTeamMember(db, 'staff', { type: 'agent' })).rejects.toThrow(/Auth pusat/)
    await expect(updateTeamMember(db, 'staff', { name: 'Updated', username: 'staff' })).resolves.toBeUndefined()
  })
})
