import 'server-only'
import { and, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, teamMembers } from '@/db/schema'
import { createStaffApplicationAccess, type ApplicationScope, type StaffAccessSnapshot } from './application-access'
import type { AuthRealm } from './provider'

/** Includes pending/uncertain/inactive rows: their presence blocks legacy login. */
export async function findPrincipalEnrollment(
  db: DbConnection,
  scope: ApplicationScope & { realm: AuthRealm; principalId: string },
) {
  const principalColumn = scope.realm === 'staff' ? iamPrincipalMappings.staffId : iamPrincipalMappings.creatorProfileId
  return (await db.select({ mapping: iamPrincipalMappings, identity: iamIdentities })
    .from(iamPrincipalMappings)
    .innerJoin(iamIdentities, eq(iamIdentities.id, iamPrincipalMappings.identityId))
    .where(and(eq(iamPrincipalMappings.organizationId, scope.organizationId), eq(iamPrincipalMappings.applicationId, scope.applicationId),
      eq(iamPrincipalMappings.realm, scope.realm), eq(principalColumn, scope.principalId))))[0] ?? null
}

export async function resolveStaffApplicationAccess(
  db: DbConnection,
  scope: ApplicationScope & { issuer: string; subject: string },
) {
  const access = createStaffApplicationAccess(scope, async () => {
    const rows = await db.select({
      identity: iamIdentities, organization: iamOrganizations, application: iamApplications,
      membership: iamMemberships, grant: iamGrants, mapping: iamPrincipalMappings, staff: teamMembers,
    }).from(iamIdentities)
      .innerJoin(iamPrincipalMappings, and(eq(iamPrincipalMappings.identityId, iamIdentities.id), eq(iamPrincipalMappings.realm, 'staff')))
      .innerJoin(iamOrganizations, eq(iamOrganizations.id, iamPrincipalMappings.organizationId))
      .innerJoin(iamApplications, eq(iamApplications.id, iamPrincipalMappings.applicationId))
      .innerJoin(iamMemberships, and(eq(iamMemberships.identityId, iamIdentities.id), eq(iamMemberships.organizationId, iamOrganizations.id)))
      .innerJoin(iamGrants, and(eq(iamGrants.identityId, iamIdentities.id), eq(iamGrants.organizationId, iamOrganizations.id), eq(iamGrants.applicationId, iamApplications.id)))
      .innerJoin(teamMembers, eq(teamMembers.id, iamPrincipalMappings.staffId))
      .where(and(eq(iamIdentities.issuer, scope.issuer), eq(iamIdentities.subject, scope.subject),
        eq(iamOrganizations.id, scope.organizationId), eq(iamApplications.id, scope.applicationId)))
      .limit(2)
    return rows.map(({ identity, organization, application, membership, grant, mapping, staff }): StaffAccessSnapshot => ({
      identity: { id: identity.subject ?? '', realm: identity.realm as AuthRealm, active: identity.active, state: identity.state as StaffAccessSnapshot['identity']['state'] },
      organization, application,
      membership: { ...membership, identityId: identity.subject ?? '' },
      grant: { ...grant, identityId: identity.subject ?? '' },
      principal: { id: staff.id, identityId: identity.subject ?? '', organizationId: mapping.organizationId,
        applicationId: mapping.applicationId, type: staff.type as 'human' | 'agent', active: mapping.active && staff.status === 'active' },
    }))
  })
  return access({ identityId: scope.subject, realm: 'staff' })
}
