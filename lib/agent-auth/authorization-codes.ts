import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { agentAuthorizationCodes, agentDelegations } from '@/db/schema'
import type { VerifiedWorkspacePrincipal } from '@/lib/workspaces/context'
import { readDelegatedDevices } from './delegations'
import { createAgentTokenFamily } from './refresh-tokens'
import { AGENT_CODE_TTL_MS, AGENT_READ_SCOPE, agentScopeAllowed, parseAgentAuthorization, validateAgentRedirect, verifyAgentPkce, type AgentAuthorization, type AgentScopeAllowance } from './contract'
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
/** Client record must come from a trusted registry, not browser/token-request metadata. */
export interface RegisteredAgentClient { id: string; redirectUris: readonly string[]; active: boolean }
async function approvedGrant(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, grantId: string, origin: string, now: number, allowedScope: AgentScopeAllowance) {
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-delegation:${grantId}`}))`)
  await readDelegatedDevices(db, principal, workspaceId, grantId, origin, now, allowedScope)
  const [grant] = await db.select().from(agentDelegations).where(and(eq(agentDelegations.workspaceId, workspaceId), eq(agentDelegations.id, grantId)))
  if (!grant) throw new Error('Invalid authorization grant')
  return grant
}
/** Called only after authenticated one-use consent; it does not establish consent itself. */
export async function issueAgentAuthorizationCode(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, grantId: string, origin: string, registered: RegisteredAgentClient, input: AgentAuthorization, now = Date.now(), allowedScope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  const params = parseAgentAuthorization(input, origin, allowedScope)
  if (!agentScopeAllowed(allowedScope, params.scope)) throw new Error('OAuth scope unavailable')
  if (!registered.active || registered.id !== params.client_id) throw new Error('Invalid OAuth client')
  validateAgentRedirect(params.redirect_uri, registered.redirectUris)
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    const grant = await approvedGrant(tx, principal, workspaceId, grantId, origin, now, allowedScope)
    if (grant.clientId !== registered.id) throw new Error('Invalid authorization grant')
    const code = `ac1_${randomBytes(32).toString('base64url')}`
    await tx.insert(agentAuthorizationCodes).values({ id: nanoid(), workspaceId, delegationId: grantId, codeHash: hash(code), clientId: registered.id, redirectUri: params.redirect_uri, resource: params.resource, codeChallenge: params.code_challenge, expiresAt: new Date(Math.min(now + AGENT_CODE_TTL_MS, Date.parse(grant.expiresAt))).toISOString() })
    return { code, state: params.state, redirectUri: params.redirect_uri }
  })
}
const exchangeSchema = z.object({ code: z.string().regex(/^ac1_[A-Za-z0-9_-]{43}$/), clientId: z.string().min(1).max(100), redirectUri: z.string().max(2048), resource: z.string().max(2048), codeVerifier: z.string().max(128) }).strict()
/** Internal scoped exchange. Public token bootstrap must derive scope/principal from trusted records, never request claims. */
export async function exchangeAgentAuthorizationCode(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, origin: string, registered: RegisteredAgentClient, input: unknown, now = Date.now(), allowedScope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  const value = exchangeSchema.parse(input)
  if (!registered.active || registered.id !== value.clientId) throw new Error('Invalid authorization code')
  validateAgentRedirect(value.redirectUri, registered.redirectUris)
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-code:${hash(value.code)}`}))`)
    const [record] = await tx.select().from(agentAuthorizationCodes).where(and(eq(agentAuthorizationCodes.workspaceId, workspaceId), eq(agentAuthorizationCodes.codeHash, hash(value.code))))
    if (!record || record.consumedAt || !Number.isFinite(Date.parse(record.expiresAt)) || Date.parse(record.expiresAt) <= now || record.clientId !== registered.id || record.redirectUri !== value.redirectUri || record.resource !== value.resource || !verifyAgentPkce(value.codeVerifier, record.codeChallenge)) throw new Error('Invalid authorization code')
    await approvedGrant(tx, principal, workspaceId, record.delegationId, origin, now, allowedScope)
    const consumed = await tx.update(agentAuthorizationCodes).set({ consumedAt: new Date(now).toISOString() }).where(and(eq(agentAuthorizationCodes.id, record.id), eq(agentAuthorizationCodes.workspaceId, workspaceId), isNull(agentAuthorizationCodes.consumedAt))).returning()
    if (consumed.length !== 1) throw new Error('Invalid authorization code')
    return createAgentTokenFamily(tx, principal, workspaceId, record.delegationId, origin, now, allowedScope)
  })
}
