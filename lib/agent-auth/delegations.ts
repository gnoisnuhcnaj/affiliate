import 'server-only'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { agentDelegations, agentDelegationDevices, agentClients, workspaceDevices, workspaceBridges } from '@/db/schema'
import { requireWorkspacePermission } from '@/lib/workspaces/access'
import type { VerifiedWorkspacePrincipal } from '@/lib/workspaces/context'
import { AGENT_CONTROL_SCOPE, AGENT_CONTROL_TTL_MS, AGENT_FAMILY_TTL_MS, AGENT_READ_SCOPE, agentResourceForScope, agentScopeAllowed, agentScopeSchema, isValidAgentDelegationExpiry, type AgentScopeAllowance } from './contract'

const consentSchema = z.object({ clientId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), deviceIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)).min(1).max(32), expiresAt: z.iso.datetime(), scope: agentScopeSchema.default(AGENT_READ_SCOPE) }).strict()
/** Internal consent persistence only. Caller must separately verify the registered OAuth client and one-use browser consent. */
export async function createAgentDelegation(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, configuredOrigin: string, input: unknown, now = Date.now(), allowedScope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  const value = consentSchema.parse(input)
  if (!agentScopeAllowed(allowedScope, value.scope)) throw new Error('Delegation scope unavailable')
  const control = value.scope === AGENT_CONTROL_SCOPE
  const maxTtl = control ? AGENT_CONTROL_TTL_MS : AGENT_FAMILY_TTL_MS
  if (!isValidAgentDelegationExpiry(value.expiresAt, now, maxTtl) || (control && value.deviceIds.length !== 1) || new Set(value.deviceIds).size !== value.deviceIds.length) throw new Error('Invalid delegation expiry/devices')
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    const context = await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', control ? 'manage' : 'view')
    const devices = await tx.select({ id: workspaceDevices.id }).from(workspaceDevices).innerJoin(workspaceBridges, and(eq(workspaceBridges.id, workspaceDevices.bridgeId), eq(workspaceBridges.workspaceId, workspaceId))).where(and(eq(workspaceDevices.workspaceId, workspaceId), inArray(workspaceDevices.id, value.deviceIds), isNull(workspaceBridges.revokedAt)))
    if (devices.length !== value.deviceIds.length) throw new Error('Device outside workspace')
    const id = nanoid()
    await tx.insert(agentDelegations).values({ id, workspaceId, identityId: context.identityId, mappingId: context.mappingId, clientId: value.clientId, resource: agentResourceForScope(configuredOrigin, value.scope), scope: value.scope, expiresAt: value.expiresAt })
    await tx.insert(agentDelegationDevices).values(value.deviceIds.map(deviceId => ({ workspaceId, delegationId: id, deviceId })))
    return { id, expiresAt: value.expiresAt, scope: value.scope }
  })
}
export async function revokeAgentDelegation(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, delegationId: string, now = Date.now()) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    const context = await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', 'view')
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-delegation:${delegationId}`}))`)
    const [grant] = await tx.select().from(agentDelegations).where(and(eq(agentDelegations.workspaceId, workspaceId), eq(agentDelegations.id, delegationId), eq(agentDelegations.identityId, context.identityId), eq(agentDelegations.mappingId, context.mappingId)))
    if (!grant) throw new Error('Delegation unavailable')
    if (!grant.revokedAt) await tx.update(agentDelegations).set({ revokedAt: new Date(now).toISOString() }).where(and(eq(agentDelegations.id, delegationId), eq(agentDelegations.workspaceId, workspaceId)))
    return { ok: true }
  })
}
/** Token lookup must derive principal/workspace/grant from stored credentials before calling this reader. */
export async function readDelegatedDevices(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, delegationId: string, configuredOrigin: string, now = Date.now(), allowedScope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-delegation:${delegationId}`}))`)
    const [grant] = await tx.select().from(agentDelegations).where(and(eq(agentDelegations.workspaceId, workspaceId), eq(agentDelegations.id, delegationId)))
    if (!grant || grant.revokedAt || !Number.isFinite(Date.parse(grant.expiresAt)) || Date.parse(grant.expiresAt) <= now || grant.resource !== agentResourceForScope(configuredOrigin, grant.scope) || !agentScopeAllowed(allowedScope, grant.scope)) throw new Error('Delegation unavailable')
    // Permission rank follows the stored grant scope, so an allowance set never demands more for a read grant.
    const context = await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', grant.scope === AGENT_CONTROL_SCOPE ? 'manage' : 'view')
    if (grant.identityId !== context.identityId || grant.mappingId !== context.mappingId) throw new Error('Delegation unavailable')
    const [client] = await tx.select().from(agentClients).where(and(eq(agentClients.workspaceId, workspaceId), eq(agentClients.id, grant.clientId)))
    if (!client?.active) throw new Error('Delegated client unavailable')
    const rows = await tx.select({ deviceId: workspaceDevices.id, name: workspaceDevices.name, state: workspaceDevices.state, seen: workspaceDevices.lastSeenAt, revoked: workspaceBridges.revokedAt }).from(agentDelegationDevices)
      .innerJoin(workspaceDevices, and(eq(workspaceDevices.workspaceId, workspaceId), eq(workspaceDevices.id, agentDelegationDevices.deviceId)))
      .innerJoin(workspaceBridges, and(eq(workspaceBridges.workspaceId, workspaceId), eq(workspaceBridges.id, workspaceDevices.bridgeId)))
      .where(and(eq(agentDelegationDevices.workspaceId, workspaceId), eq(agentDelegationDevices.delegationId, delegationId))).limit(32)
    return rows.map(row => ({ deviceId: row.deviceId, name: row.name, online: !row.revoked && row.state === 'device' && !!row.seen && now - Date.parse(row.seen) >= 0 && now - Date.parse(row.seen) < 45_000 }))
  })
}
