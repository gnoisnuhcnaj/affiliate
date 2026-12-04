import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { agentAccessTokens, agentDelegations, agentRefreshTokens, agentTokenFamilies } from '@/db/schema'
import type { VerifiedWorkspacePrincipal } from '@/lib/workspaces/context'
import { readDelegatedDevices } from './delegations'
import { AGENT_ACCESS_TTL_MS, AGENT_FAMILY_TTL_MS, AGENT_READ_SCOPE, agentScopeAllowed, agentScopeSchema, type AgentScopeAllowance } from './contract'
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
async function mint(db: DbConnection, workspaceId: string, family: { id: string; delegationId: string; expiresAt: string }, now: number, storedScope: string) {
  const issuedScope = agentScopeSchema.parse(storedScope)
  const accessToken = `agt1_${randomBytes(32).toString('base64url')}`, refreshToken = `agr1_${randomBytes(32).toString('base64url')}`
  const expiresAt = new Date(Math.min(now + AGENT_ACCESS_TTL_MS, Date.parse(family.expiresAt))).toISOString()
  await db.insert(agentAccessTokens).values({ id: nanoid(), workspaceId, delegationId: family.delegationId, familyId: family.id, tokenHash: hash(accessToken), expiresAt })
  await db.insert(agentRefreshTokens).values({ id: nanoid(), workspaceId, familyId: family.id, tokenHash: hash(refreshToken) })
  // The issued token advertises the grant's actual stored scope, never a caller-supplied widening.
  return { accessToken, refreshToken, tokenType: 'Bearer' as const, scope: issuedScope, expiresAt }
}
/** Internal scoped issuance, called only after verified code/consent. No public token bootstrap. */
export async function createAgentTokenFamily(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, delegationId: string, origin: string, now = Date.now(), allowedScope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-delegation:${delegationId}`}))`)
    await readDelegatedDevices(tx, principal, workspaceId, delegationId, origin, now, allowedScope)
    const [grant] = await tx.select().from(agentDelegations).where(and(eq(agentDelegations.workspaceId, workspaceId), eq(agentDelegations.id, delegationId)))
    if (!grant || !agentScopeAllowed(allowedScope, grant.scope)) throw new Error('Delegation unavailable')
    const family = { id: nanoid(), delegationId, expiresAt: new Date(Math.min(now + AGENT_FAMILY_TTL_MS, Date.parse(grant.expiresAt))).toISOString() }
    await tx.insert(agentTokenFamilies).values({ ...family, workspaceId })
    return mint(tx, workspaceId, family, now, grant.scope)
  })
}
export async function rotateAgentRefreshToken(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, clientId: string, token: string, origin: string, now = Date.now(), allowedScope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  if (!/^agr1_[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid refresh credential')
  const outcome = await db.transaction(async transaction => {
    const tx = transaction as DbConnection
    const [record] = await tx.select().from(agentRefreshTokens).where(and(eq(agentRefreshTokens.workspaceId, workspaceId), eq(agentRefreshTokens.tokenHash, hash(token))))
    if (!record) return null
    // All family operations serialize; revoke commits before an error is reported outside this transaction.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-family:${record.familyId}`}))`)
    const [family] = await tx.select().from(agentTokenFamilies).where(and(eq(agentTokenFamilies.workspaceId, workspaceId), eq(agentTokenFamilies.id, record.familyId)))
    if (!family || family.revokedAt || !Number.isFinite(Date.parse(family.expiresAt)) || Date.parse(family.expiresAt) <= now) return null
    await readDelegatedDevices(tx, principal, workspaceId, family.delegationId, origin, now, allowedScope)
    const [grant] = await tx.select().from(agentDelegations).where(and(eq(agentDelegations.workspaceId, workspaceId), eq(agentDelegations.id, family.delegationId)))
    if (!grant || grant.clientId !== clientId || !agentScopeAllowed(allowedScope, grant.scope)) return null
    const [current] = await tx.select().from(agentRefreshTokens).where(and(eq(agentRefreshTokens.workspaceId, workspaceId), eq(agentRefreshTokens.id, record.id)))
    if (!current) return null
    if (current.consumedAt) {
      await tx.update(agentTokenFamilies).set({ revokedAt: new Date(now).toISOString() }).where(and(eq(agentTokenFamilies.workspaceId, workspaceId), eq(agentTokenFamilies.id, family.id)))
      return null
    }
    await tx.update(agentRefreshTokens).set({ consumedAt: new Date(now).toISOString() }).where(and(eq(agentRefreshTokens.workspaceId, workspaceId), eq(agentRefreshTokens.id, current.id)))
    return mint(tx, workspaceId, family, now, grant.scope)
  })
  if (!outcome) throw new Error('Refresh credential unavailable or reused')
  return outcome
}
