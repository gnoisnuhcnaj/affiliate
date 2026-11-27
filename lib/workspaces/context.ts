import 'server-only'
import { assertConfiguredInventoryContext } from '@/lib/agent-auth/internal-inventory-policy'
import { WorkspaceUnavailableError } from './errors'
import { and, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, teamMembers, workspaceMembers, workspaces } from '@/db/schema'

/** Construct only after session verification; never deserialize a principal from request JSON. */
export interface VerifiedWorkspacePrincipal {
  identityId: string; issuer: string; subject: string; staffId: string; applicationId: string; realm: 'staff' | 'creator'
}
export interface WorkspaceContext {
  workspaceId: string; organizationId: string; applicationId: string; identityId: string; staffId: string; mappingId: string
}

/** Fresh DB evaluation; request workspace IDs select a scope, never grant authority. */
export async function resolveWorkspaceContext(db: DbConnection, principal: VerifiedWorkspacePrincipal, requestedWorkspaceId: string): Promise<WorkspaceContext | null> {
  if (principal.realm !== 'staff' || principal.staffId === 'dev' || !requestedWorkspaceId.trim() || !principal.identityId || !principal.staffId || !principal.applicationId || !principal.issuer || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(principal.subject)) return null
  const rows = await db.select({
    workspaceId: workspaces.id, organizationId: workspaces.organizationId, applicationId: workspaces.applicationId,
    identityId: iamIdentities.id, staffId: teamMembers.id, mappingId: iamPrincipalMappings.id,
  }).from(workspaces)
    .innerJoin(workspaceMembers, and(eq(workspaceMembers.workspaceId, workspaces.id), eq(workspaceMembers.organizationId, workspaces.organizationId), eq(workspaceMembers.applicationId, workspaces.applicationId), eq(workspaceMembers.active, true)))
    .innerJoin(iamIdentities, and(eq(iamIdentities.id, workspaceMembers.identityId), eq(iamIdentities.active, true), eq(iamIdentities.state, 'provisioned'), eq(iamIdentities.realm, 'staff')))
    .innerJoin(iamPrincipalMappings, and(eq(iamPrincipalMappings.id, workspaceMembers.mappingId), eq(iamPrincipalMappings.identityId, iamIdentities.id), eq(iamPrincipalMappings.organizationId, workspaces.organizationId), eq(iamPrincipalMappings.applicationId, workspaces.applicationId), eq(iamPrincipalMappings.realm, 'staff'), eq(iamPrincipalMappings.active, true)))
    .innerJoin(iamMemberships, and(eq(iamMemberships.organizationId, workspaces.organizationId), eq(iamMemberships.identityId, iamIdentities.id), eq(iamMemberships.active, true)))
    .innerJoin(iamGrants, and(eq(iamGrants.organizationId, workspaces.organizationId), eq(iamGrants.identityId, iamIdentities.id), eq(iamGrants.applicationId, workspaces.applicationId), eq(iamGrants.active, true)))
    .innerJoin(iamOrganizations, and(eq(iamOrganizations.id, workspaces.organizationId), eq(iamOrganizations.active, true)))
    .innerJoin(iamApplications, and(eq(iamApplications.id, workspaces.applicationId), eq(iamApplications.active, true)))
    .innerJoin(teamMembers, and(eq(teamMembers.id, iamPrincipalMappings.staffId), eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active')))
    .where(and(eq(workspaces.id, requestedWorkspaceId), eq(workspaces.active, true), eq(workspaces.applicationId, principal.applicationId), eq(iamIdentities.id, principal.identityId), eq(iamIdentities.issuer, principal.issuer), eq(iamIdentities.subject, principal.subject), eq(teamMembers.id, principal.staffId))).limit(2)
  if (rows.length !== 1) return null
  try { assertConfiguredInventoryContext(rows[0].workspaceId, rows[0].organizationId, rows[0].applicationId) }
  catch { return null }
  return rows[0]
}

/** Deliberate release blocker until every business/media/worker surface is scoped. */
export function assertCustomerWorkspaceAccess(): void {
  throw new WorkspaceUnavailableError()
}
