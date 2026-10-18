import 'server-only'
import { and, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, teamMembers } from '@/db/schema'
import type { ApplicationScope } from './application-access'

/** Company authority is explicit; a local app admin alone is not sufficient. */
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
