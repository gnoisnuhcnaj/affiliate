import 'server-only'
import { assertConfiguredInventoryContext } from './internal-inventory-policy'
import { createHash } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { agentClients, agentDelegations } from '@/db/schema'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import type { VerifiedWorkspacePrincipal } from '@/lib/workspaces/context'
import { readDevicesWithAccessToken } from './access-tokens'
import { exchangeAgentAuthorizationCode } from './authorization-codes'
import { rotateAgentRefreshToken } from './refresh-tokens'
import { reserveAgentAttempt } from './rate-limit'
import { AGENT_READ_SCOPE, agentAllowedResources, agentResourceForScope, type AgentScopeAllowance } from './contract'

type Kind = 'access' | 'code' | 'refresh'
const patterns = { access: /^agt1_[A-Za-z0-9_-]{43}$/, code: /^ac1_[A-Za-z0-9_-]{43}$/, refresh: /^agr1_[A-Za-z0-9_-]{43}$/ }
export async function resolveAgentCredential(db: DbConnection, kind: Kind, token: string) {
  if (!patterns[kind].test(token)) throw new Error('Invalid agent credential')
  const hash = createHash('sha256').update(token).digest('hex')
  const result = await db.execute(sql`select * from public.agent_credential_context(${kind}, ${hash})`)
  const rows = ('rows' in result ? result.rows : result) as Array<{ workspace_id: string; delegation_id: string; client_id: string; identity_id: string; issuer: string; subject: string; staff_id: string; application_id: string }>
  if (rows.length !== 1) throw new Error('Agent credential unavailable')
  const row = rows[0]
  assertConfiguredInventoryContext(row.workspace_id, undefined, row.application_id)
  const principal: VerifiedWorkspacePrincipal = { identityId: row.identity_id, issuer: row.issuer, subject: row.subject, staffId: row.staff_id, applicationId: row.application_id, realm: 'staff' }
  return { principal, workspaceId: row.workspace_id, delegationId: row.delegation_id, clientId: row.client_id }
}
/** Restricted runtime DB only; grant/identity/workspace never come from token-request JSON. */
export async function exchangeAgentCredential(db: DbConnection, origin: string, input: { kind: 'code'; token: string; clientId: string; redirectUri: string; resource: string; verifier: string } | { kind: 'refresh'; token: string; clientId: string; resource: string }, now = Date.now(), allowedScope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  if (!agentAllowedResources(origin, allowedScope).includes(input.resource)) throw new Error('Invalid resource')
  const context = await resolveAgentCredential(db, input.kind, input.token)
  if (context.clientId !== input.clientId) throw new Error('Invalid client')
  // Rotation owns its transaction so replay revocation commits before throwing.
  const result = await withWorkspaceTransaction(db, context.principal, context.workspaceId, async tx => {
    const [client] = await tx.select().from(agentClients).where(and(eq(agentClients.workspaceId, context.workspaceId), eq(agentClients.id, context.clientId)))
    if (!client?.active || !await reserveAgentAttempt(tx, context.workspaceId, context.clientId, 'token', now)) return { error: true as const }
    if (input.kind === 'code') {
      try { return { value: await exchangeAgentAuthorizationCode(tx, context.principal, context.workspaceId, origin, client, { code: input.token, clientId: input.clientId, redirectUri: input.redirectUri, resource: input.resource, codeVerifier: input.verifier }, now, allowedScope) } }
      catch { return { error: true as const } }
    }
    // Capture the error inside the outer transaction; nested family revocation must not roll back.
    try { return { value: await rotateAgentRefreshToken(tx, context.principal, context.workspaceId, input.clientId, input.token, origin, now, allowedScope) } }
    catch { return { error: true as const } }
  })
  if (!('value' in result) || !result.value) throw new Error('Invalid grant')
  return result.value
}
export async function readAgentCredentialDevices(db: DbConnection, origin: string, token: string, now = Date.now()) {
  const context = await resolveAgentCredential(db, 'access', token)
  return withWorkspaceTransaction(db, context.principal, context.workspaceId, tx => readDevicesWithAccessToken(tx, context.principal, context.workspaceId, token, origin, now))
}
export async function revokeAgentCredential(db: DbConnection, origin: string, token: string, clientId: string, now = Date.now()) {
  const kind = patterns.access.test(token) ? 'access' : 'refresh'
  let context: Awaited<ReturnType<typeof resolveAgentCredential>>
  try { context = await resolveAgentCredential(db, kind, token) } catch { return }
  if (context.clientId !== clientId) return
  await withWorkspaceTransaction(db, context.principal, context.workspaceId, async tx => {
    const [grant] = await tx.select().from(agentDelegations).where(and(eq(agentDelegations.workspaceId, context.workspaceId), eq(agentDelegations.id, context.delegationId)))
    const [client] = await tx.select().from(agentClients).where(and(eq(agentClients.workspaceId, context.workspaceId), eq(agentClients.id, context.clientId)))
    if (!client || !grant || grant.resource !== agentResourceForScope(origin, grant.scope)) return
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-delegation:${grant.id}`}))`)
    await tx.update(agentDelegations).set({ revokedAt: new Date(now).toISOString() }).where(and(eq(agentDelegations.workspaceId, context.workspaceId), eq(agentDelegations.id, grant.id)))
    // Family/access records remain for replay detection and audit; grant revocation invalidates all readers.
  })
}
