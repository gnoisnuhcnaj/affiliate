import 'server-only'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { workspaces } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { agentResource } from './contract'

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
export interface InternalInventoryBinding {
  workspaceId: string
  organizationId: string
  applicationId: string
  origin: string
}

/** Explicit single-company read-only release, independent of the customer activation gate.
 * Configuration selects a scope, not a user grant. Fresh session/OAuth/bridge checks still apply.
 */
export function getInternalInventoryBinding(): InternalInventoryBinding {
  if (process.env.INTERNAL_INVENTORY_ENABLED !== 'true' || process.env.AUTH_PROVIDER !== 'supabase') throw new Error('Internal inventory is not configured')
  const configuredOrigin = process.env.AUTH_APP_ORIGIN ?? ''
  const origin = new URL(agentResource(configuredOrigin)).origin
  if (configuredOrigin !== origin) throw new Error('Canonical internal inventory origin required')
  return {
    workspaceId: id.parse(process.env.INTERNAL_INVENTORY_WORKSPACE_ID),
    organizationId: id.parse(process.env.AUTH_ORGANIZATION_ID),
    applicationId: id.parse(process.env.AUTH_APPLICATION_ID),
    origin,
  }
}
export function assertInternalInventoryWorkspace(binding: InternalInventoryBinding, workspaceId: string): void {
  if (binding.workspaceId !== workspaceId) throw new Error('Workspace outside internal inventory deployment')
}

/** Runtime registration is validated from actual DB state, never implicitly created/backfilled. */
export async function validateInternalInventoryBinding(db: DbConnection, binding: InternalInventoryBinding): Promise<void> {
  const rows = await db.select({ organizationId: workspaces.organizationId, applicationId: workspaces.applicationId, active: workspaces.active }).from(workspaces).where(eq(workspaces.id, binding.workspaceId)).limit(2)
  if (rows.length !== 1 || !rows[0].active || rows[0].organizationId !== binding.organizationId || rows[0].applicationId !== binding.applicationId) throw new Error('Internal inventory workspace registration mismatch')
}

/** Shared resolver protection while running the single-company inventory deployment.
 * Disabled mode keeps historical local/disposable behavior; malformed enabled mode fails closed.
 */
export function assertConfiguredInventoryContext(workspaceId: string, organizationId?: string, applicationId?: string): void {
  if (process.env.INTERNAL_INVENTORY_ENABLED !== 'true') return
  const binding = getInternalInventoryBinding()
  assertInternalInventoryWorkspace(binding, workspaceId)
  if (organizationId !== undefined && organizationId !== binding.organizationId || applicationId !== undefined && applicationId !== binding.applicationId) throw new Error('Identity outside internal inventory deployment')
}
