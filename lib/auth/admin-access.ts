import 'server-only'
import { and, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, teamMembers } from '@/db/schema'
import type { ApplicationScope } from './application-access'

/** Company authority is explicit; a local app admin alone is not sufficient. */
export async function listCompanyOwnerStaffIds(db: DbConnection, scope: ApplicationScope & { issuer: string }): Promise<Set<string>> {
  const rows = await db.select({ staffId: teamMembers.id }).from(iamPrincipalMappings)
    .innerJoin(iamIdentities, eq(iamIdentities.id, iamPrincipalMappings.identityId))
    .innerJoin(iamMemberships, and(eq(iamMemberships.identityId, iamIdentities.id), eq(iamMemberships.organizationId, scope.organizationId)))
    .innerJoin(iamOrganizations, eq(iamOrganizations.id, scope.organizationId))
    .innerJoin(iamApplications, eq(iamApplications.id, scope.applicationId))
    .innerJoin(iamGrants, and(eq(iamGrants.identityId, iamIdentities.id), eq(iamGrants.organizationId, scope.organizationId), eq(iamGrants.applicationId, scope.applicationId)))
    .innerJoin(teamMembers, eq(teamMembers.id, iamPrincipalMappings.staffId))
    .where(and(eq(iamPrincipalMappings.organizationId, scope.organizationId), eq(iamPrincipalMappings.applicationId, scope.applicationId),
      eq(iamPrincipalMappings.realm, 'staff'), eq(iamIdentities.issuer, scope.issuer), eq(iamIdentities.realm, 'staff'),
      eq(iamIdentities.state, 'provisioned'), eq(iamIdentities.active, true), eq(iamMemberships.role, 'owner'),
      eq(iamMemberships.active, true), eq(iamPrincipalMappings.active, true), eq(iamOrganizations.active, true),
      eq(iamApplications.active, true), eq(iamGrants.active, true), eq(teamMembers.role, 'admin'),
      eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active')))
  return new Set(rows.map((row) => row.staffId))
}

export async function requireCompanyOwner(db: DbConnection, scope: ApplicationScope & { issuer: string }, actorStaffId: string) {
  const [row] = await db.select({ identity: iamIdentities, membership: iamMemberships, mapping: iamPrincipalMappings,
    organization: iamOrganizations, application: iamApplications, grant: iamGrants, staff: teamMembers })
    .from(iamPrincipalMappings)
    .innerJoin(iamIdentities, eq(iamIdentities.id, iamPrincipalMappings.identityId))
    .innerJoin(iamMemberships, and(eq(iamMemberships.identityId, iamIdentities.id), eq(iamMemberships.organizationId, scope.organizationId)))
    .innerJoin(iamOrganizations, eq(iamOrganizations.id, scope.organizationId))
    .innerJoin(iamApplications, eq(iamApplications.id, scope.applicationId))
    .innerJoin(iamGrants, and(eq(iamGrants.identityId, iamIdentities.id), eq(iamGrants.organizationId, scope.organizationId), eq(iamGrants.applicationId, scope.applicationId)))
    .innerJoin(teamMembers, eq(teamMembers.id, iamPrincipalMappings.staffId))
    .where(and(eq(iamPrincipalMappings.organizationId, scope.organizationId), eq(iamPrincipalMappings.applicationId, scope.applicationId),
      eq(teamMembers.id, actorStaffId), eq(iamIdentities.issuer, scope.issuer))).limit(1)
  if (!row || row.staff.role !== 'admin' || row.staff.type !== 'human' || row.staff.status !== 'active' ||
    row.identity.realm !== 'staff' || row.identity.state !== 'provisioned' || !row.identity.subject || !row.identity.active ||
    row.membership.role !== 'owner' || !row.membership.active || !row.mapping.active || !row.organization.active || !row.application.active || !row.grant.active) {
    throw new Error('Akses pengelola perusahaan diperlukan')
  }
  return row
}
