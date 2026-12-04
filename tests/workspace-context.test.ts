import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { iamOrganizations, iamApplications, iamIdentities, iamMemberships, iamGrants, iamPrincipalMappings, teamMembers, workspaces, workspaceMembers } from '@/db/schema'
import { resolveWorkspaceContext, assertCustomerWorkspaceAccess } from '@/lib/workspaces/context'

describe('workspace authorization foundation', () => {
  it('requires exact fresh identity, company, app and workspace membership; no dev/Creator fallback', async () => {
    const db = await createTestDb()
    await db.insert(iamOrganizations).values([{ id: 'company-a', name: 'A' }, { id: 'company-b', name: 'B' }])
    await db.insert(iamApplications).values({ id: 'test-affiliate', name: 'Affiliate' })
    await db.insert(iamIdentities).values({ id: 'identity-a', issuer: 'https://auth.example.test/auth/v1', subject: '00000000-0000-4000-8000-000000000001', realm: 'staff', username: 'staff-a', email: 'a@example.test', state: 'provisioned' })
    await db.insert(teamMembers).values({ id: 'staff-a', name: 'Staff A', type: 'human', status: 'active' })
    await db.insert(iamMemberships).values({ organizationId: 'company-a', identityId: 'identity-a', role: 'owner' })
    await db.insert(iamGrants).values({ organizationId: 'company-a', identityId: 'identity-a', applicationId: 'test-affiliate' })
    await db.insert(iamPrincipalMappings).values({ id: 'mapping-a', organizationId: 'company-a', applicationId: 'test-affiliate', identityId: 'identity-a', realm: 'staff', staffId: 'staff-a' })
    await db.insert(workspaces).values([{ id: 'workspace-a', organizationId: 'company-a', applicationId: 'test-affiliate', name: 'A' }, { id: 'workspace-b', organizationId: 'company-b', applicationId: 'test-affiliate', name: 'B' }])
    await db.insert(workspaceMembers).values({ workspaceId: 'workspace-a', organizationId: 'company-a', applicationId: 'test-affiliate', identityId: 'identity-a', mappingId: 'mapping-a' })
    const principal = { identityId: 'identity-a', issuer: 'https://auth.example.test/auth/v1', subject: '00000000-0000-4000-8000-000000000001', staffId: 'staff-a', applicationId: 'test-affiliate', realm: 'staff' as const }
    const allowed = await resolveWorkspaceContext(db, principal, 'workspace-a')
    expect(allowed).toMatchObject({ workspaceId: 'workspace-a', organizationId: 'company-a', staffId: 'staff-a' })
    expect(await resolveWorkspaceContext(db, principal, 'workspace-b')).toBeNull()
    expect(await resolveWorkspaceContext(db, { ...principal, realm: 'creator' }, 'workspace-a')).toBeNull()
    expect(await resolveWorkspaceContext(db, { ...principal, staffId: 'dev' }, 'workspace-a')).toBeNull()
    expect(await resolveWorkspaceContext(db, { ...principal, subject: '00000000-0000-4000-8000-000000000002' }, 'workspace-a')).toBeNull()
    const revocations = [
      { table: iamGrants, column: iamGrants.identityId, value: 'identity-a' },
      { table: iamMemberships, column: iamMemberships.identityId, value: 'identity-a' },
      { table: iamPrincipalMappings, column: iamPrincipalMappings.id, value: 'mapping-a' },
      { table: iamIdentities, column: iamIdentities.id, value: 'identity-a' },
      { table: iamOrganizations, column: iamOrganizations.id, value: 'company-a' },
      { table: iamApplications, column: iamApplications.id, value: 'test-affiliate' },
      { table: workspaceMembers, column: workspaceMembers.identityId, value: 'identity-a' },
      { table: workspaces, column: workspaces.id, value: 'workspace-a' },
    ]
    for (const { table, column, value } of revocations) {
      await db.update(table).set({ active: false }).where(eq(column, value))
      expect(await resolveWorkspaceContext(db, principal, 'workspace-a')).toBeNull()
      await db.update(table).set({ active: true }).where(eq(column, value))
    }
    // Membership in the wrong company cannot be attached to another workspace.
    await expect(db.insert(workspaceMembers).values({ workspaceId: 'workspace-b', organizationId: 'company-a', applicationId: 'test-affiliate', identityId: 'identity-a', mappingId: 'mapping-a' })).rejects.toThrow()
  })
  it('keeps customer access unavailable even if an environment flag is accidentally enabled', () => {
    expect(() => assertCustomerWorkspaceAccess()).toThrow(/belum tersedia/)
  })
})
