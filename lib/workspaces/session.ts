import 'server-only'
import type { DbConnection } from '@/db'
import { and, eq } from 'drizzle-orm'
import { workspaces } from '@/db/schema'
import { requireWorkspacePermission } from './access'
import { WorkspaceAccessError } from './errors'
import { resolveProviderSession } from '@/lib/auth/runtime'
import { isOpaqueSessionToken } from '@/lib/auth/session-store'
import { resolveWorkspaceContext, type VerifiedWorkspacePrincipal } from './context'

/** Server-only: derive workspace identity from the verified opaque session, never request fields.
 * Current provider resolution remains deployment-scoped; multi-company login is not enabled here.
 */
async function verifyWorkspaceStaff(db: DbConnection, token: string | undefined) {
  if (!isOpaqueSessionToken(token)) return null
  const session = await resolveProviderSession(db, token, 'staff')
  if (!session || session.mapping.realm !== 'staff' || !session.mapping.staffId) return null
  const principal: VerifiedWorkspacePrincipal = {
    identityId: session.identityId, issuer: session.envelope.issuer, subject: session.subject,
    staffId: session.mapping.staffId, applicationId: session.mapping.applicationId, realm: 'staff',
  }
  return { session, principal }
}

/** Verified opaque staff principal without requiring a registered workspace yet.
 * Used only by the internal inventory activation seam (registration chicken-and-egg).
 */
export async function resolveVerifiedStaffPrincipal(db: DbConnection, token: string | undefined) {
  const verified = await verifyWorkspaceStaff(db, token)
  if (!verified) return null
  return {
    principal: verified.principal,
    mappingId: verified.session.mapping.id,
    organizationId: verified.session.envelope.organizationId,
    applicationId: verified.session.envelope.applicationId,
  }
}

export async function resolveWorkspaceSession(db: DbConnection, token: string | undefined, workspaceId: string) {
  const verified = await verifyWorkspaceStaff(db, token)
  if (!verified) return null
  const { session, principal } = verified
  const context = await resolveWorkspaceContext(db, principal, workspaceId)
  if (!context || context.mappingId !== session.mapping.id || context.organizationId !== session.mapping.organizationId || context.applicationId !== session.envelope.applicationId || context.organizationId !== session.envelope.organizationId) return null
  // Do not expose provider credentials, envelope or raw session token to consumers.
  return { principal, context }
}

/** Current provider session has exactly one organization/application context. Never enumerate other companies. */
export async function listSessionAgentWorkspaces(db: DbConnection, token: string | undefined) {
  const verified = await verifyWorkspaceStaff(db, token)
  if (!verified) return null
  const { session, principal } = verified
  const [workspace] = await db.select({ id: workspaces.id, name: workspaces.name }).from(workspaces).where(and(
    eq(workspaces.organizationId, session.mapping.organizationId),
    eq(workspaces.applicationId, session.mapping.applicationId),
    eq(workspaces.active, true),
  )).limit(1)
  if (!workspace) return []
  try {
    const context = await requireWorkspacePermission(db, principal, workspace.id, '/accounts', 'view')
    if (context.mappingId !== session.mapping.id || context.organizationId !== session.envelope.organizationId || context.applicationId !== session.envelope.applicationId) return []
    return [workspace]
  } catch (error) {
    if (error instanceof WorkspaceAccessError) return []
    throw error
  }
}
