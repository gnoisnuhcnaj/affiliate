import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { agentAccessTokens, agentDelegations, agentTokenFamilies } from '@/db/schema'
import type { VerifiedWorkspacePrincipal } from '@/lib/workspaces/context'
import { readDelegatedDevices } from './delegations'
import { AGENT_ACCESS_TTL_MS, AGENT_READ_SCOPE, agentResourceForScope, type AgentScopeAllowance } from './contract'
const digest = (token: string) => createHash('sha256').update(token).digest('hex')
/** Internal issuance seam only, not an OAuth token endpoint or authorization-code exchange. */
export async function issueDelegatedAccessToken(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, delegationId: string, configuredOrigin: string, now = Date.now()) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-delegation:${delegationId}`}))`)
    await readDelegatedDevices(tx, principal, workspaceId, delegationId, configuredOrigin, now)
    const [grant] = await tx.select().from(agentDelegations).where(and(eq(agentDelegations.workspaceId, workspaceId), eq(agentDelegations.id, delegationId)))
    if (!grant || grant.resource !== agentResourceForScope(configuredOrigin, grant.scope)) throw new Error('Delegation unavailable')
    const expiresAt = new Date(Math.min(now + AGENT_ACCESS_TTL_MS, Date.parse(grant.expiresAt))).toISOString()
    const accessToken = `agt1_${randomBytes(32).toString('base64url')}`
    await tx.insert(agentAccessTokens).values({ id: nanoid(), workspaceId, delegationId, tokenHash: digest(accessToken), expiresAt })
    return { accessToken, tokenType: 'Bearer' as const, expiresAt, scope: grant.scope }
  })
}
/** Trusted workspace context is required; no owner-role global token lookup is exposed. */
export async function readDevicesWithAccessToken(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, token: string, configuredOrigin: string, now = Date.now()) {
  return withAgentAccessToken(db, principal, workspaceId, token, configuredOrigin, now, AGENT_READ_SCOPE, async (_tx, _id, devices) => devices)
}

export async function withAgentAccessToken<T>(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, token: string, configuredOrigin: string, now: number, scope: AgentScopeAllowance, run: (tx: DbConnection, delegationId: string, devices: Awaited<ReturnType<typeof readDelegatedDevices>>) => Promise<T>) {
  if (!/^agt1_[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid agent credential')
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    const [record] = await tx.select().from(agentAccessTokens).where(and(eq(agentAccessTokens.workspaceId, workspaceId), eq(agentAccessTokens.tokenHash, digest(token))))
    if (!record || record.revokedAt || !Number.isFinite(Date.parse(record.expiresAt)) || Date.parse(record.expiresAt) <= now) throw new Error('Agent credential unavailable')
    if (record.familyId) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-family:${record.familyId}`}))`)
      const [family] = await tx.select().from(agentTokenFamilies).where(and(eq(agentTokenFamilies.workspaceId, workspaceId), eq(agentTokenFamilies.id, record.familyId)))
      if (!family || family.delegationId !== record.delegationId || family.revokedAt || !Number.isFinite(Date.parse(family.expiresAt)) || Date.parse(family.expiresAt) <= now) throw new Error('Agent token family unavailable')
    }
    const devices = await readDelegatedDevices(tx, principal, workspaceId, record.delegationId, configuredOrigin, now, scope)
    return run(tx, record.delegationId, devices)
  })
}
