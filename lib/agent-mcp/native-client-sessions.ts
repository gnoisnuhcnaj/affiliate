import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { and, desc, eq, sql, isNull, gt, inArray } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { nativeMcpClientSessions, nativeMobileSessions, agentDelegations, workspaceBridges, workspaceDevices, agentDelegationDevices } from '@/db/schema'
import { resolveAgentCredential } from '@/lib/agent-auth/runtime'
import { withAgentAccessToken } from '@/lib/agent-auth/access-tokens'
import { AGENT_CONTROL_SCOPE } from '@/lib/agent-auth/contract'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import { nativeSessionSchema, assertNativeSession, type NativeMobileSession } from '@/connector/protocol/native-mobile-session'

/** The office PC reports its phones every ten seconds, so one missed report is over within this time. */
const PHONE_RETURNS_WITHIN_MS = 15_000

/**
 * A phone is regularly out of sight for a moment, for example right after a test. Only for checks
 * that send nothing to the phone: whatever is passed in here may run several times.
 */
export async function untilPhoneReturns<T>(check: () => Promise<T>, patienceMs = PHONE_RETURNS_WITHIN_MS): Promise<T> {
  const deadline = Date.now() + patienceMs
  for (;;) {
    try {
      return await check()
    } catch (error) {
      if (!(error instanceof NativeConnectorUnavailableError) || Date.now() >= deadline) throw error
      await wait(Math.min(2_000, Math.max(deadline - Date.now(), 1)))
    }
  }
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
/**
 * Clients rarely say goodbye: every new chat opens a session that lives as long as the grant. The
 * oldest makes room for a new one; refusing would lock the agent out until its grant runs out.
 */
export const MAX_CLIENT_SESSIONS = 32
const pattern = /^nmcp_[A-Za-z0-9_-]{43}$/

export class NativeAuthError extends Error {
  constructor(message = 'Native credential unavailable') {
    super(message)
    this.name = 'NativeAuthError'
  }
}

export class NativeConnectorUnavailableError extends Error {
  constructor(message = 'Native connector session unavailable') {
    super(message)
    this.name = 'NativeConnectorUnavailableError'
  }
}

/**
 * Seamless Plug-and-Play bridge session continuity (ADR-0084):
 * When a paired Windows connector restarts or replugs USB, `registerCatalog` revokes the
 * previous `native_mobile_sessions` row and inserts a fresh one for the exact same
 * `(workspaceId, bridgeId, generation, catalogDigest)`. If exactly one unrevoked,
 * non-expired successor exists, resolve to it so active 12h MCP client sessions survive
 * reboots/replugs without 503 interruptions. Fails closed if the bridge is offline,
 * re-paired (`generation` changed), or the 34-tool `catalogDigest` changed.
 */
export async function resolveLiveConnectorSession(
  tx: DbConnection,
  selected: typeof nativeMobileSessions.$inferSelect,
  now: number,
): Promise<typeof nativeMobileSessions.$inferSelect> {
  if (!selected.revokedAt && Date.parse(selected.expiresAt) > now) {
    return selected
  }
  const liveRows = await tx
    .select()
    .from(nativeMobileSessions)
    .where(
      and(
        eq(nativeMobileSessions.workspaceId, selected.workspaceId),
        eq(nativeMobileSessions.bridgeId, selected.bridgeId),
        eq(nativeMobileSessions.generation, selected.generation),
        eq(nativeMobileSessions.catalogDigest, selected.catalogDigest),
        isNull(nativeMobileSessions.revokedAt),
        sql`${nativeMobileSessions.expiresAt}::timestamptz > ${new Date(now).toISOString()}::timestamptz`,
      ),
    )
    .limit(2)
  return liveRows.length === 1 ? liveRows[0] : selected
}

/** Authenticated server-side MCP session handles. No bearer token or raw session handle is stored. */
export function createNativeClientSessionStore(db: DbConnection, origin: string) {
  async function authenticated<T>(token: string, run: (tx: DbConnection, context: Awaited<ReturnType<typeof resolveAgentCredential>>, delegationId: string) => Promise<T>, now: number): Promise<T> {
    let context: Awaited<ReturnType<typeof resolveAgentCredential>>
    try {
      context = await resolveAgentCredential(db, 'access', token)
    } catch (error) {
      throw new NativeAuthError(error instanceof Error ? error.message : 'Native credential unavailable')
    }
    let ranCallback = false
    let callbackError: unknown
    try {
      return await withWorkspaceTransaction(db, context.principal, context.workspaceId, tx =>
        withAgentAccessToken(tx, context.principal, context.workspaceId, token, origin, now, AGENT_CONTROL_SCOPE, async (scoped, delegationId) => {
          ranCallback = true
          try {
            return await run(scoped, context, delegationId)
          } catch (error) {
            callbackError = error
            throw error
          }
        }),
      )
    } catch (error) {
      if (ranCallback && error === callbackError) throw error
      throw new NativeAuthError(error instanceof Error ? error.message : 'Native credential unavailable')
    }
  }
  async function connector(tx: DbConnection, supplied: NativeMobileSession, now: number) {
    const [row] = await tx.select().from(nativeMobileSessions).where(and(eq(nativeMobileSessions.id, supplied.sessionId), eq(nativeMobileSessions.workspaceId, supplied.workspaceId)))
    if (!row || row.revokedAt) throw new NativeConnectorUnavailableError('Native connector session unavailable')
    const [bridge] = await tx.select({ revokedAt: workspaceBridges.revokedAt, generation: workspaceBridges.generation }).from(workspaceBridges).where(and(eq(workspaceBridges.workspaceId, supplied.workspaceId), eq(workspaceBridges.id, row.bridgeId)))
    if (!bridge || bridge.revokedAt || bridge.generation !== row.generation) throw new NativeConnectorUnavailableError('Native connector bridge unavailable')
    const bound = nativeSessionSchema.parse({ workspaceId: row.workspaceId, bridgeId: row.bridgeId, generation: row.generation, sessionId: row.id, catalogDigest: row.catalogDigest, expiresAt: row.expiresAt })
    try {
      assertNativeSession(bound, supplied, now)
    } catch (error) {
      throw new NativeConnectorUnavailableError(error instanceof Error ? error.message : 'Native connector session expired')
    }
    return bound
  }
  async function approvedBridge(tx: DbConnection, workspaceId: string, delegationId: string, bridgeId: string) {
    const devices = await tx.select({ bridgeId: workspaceDevices.bridgeId }).from(agentDelegationDevices).innerJoin(workspaceDevices, and(eq(workspaceDevices.workspaceId, agentDelegationDevices.workspaceId), eq(workspaceDevices.id, agentDelegationDevices.deviceId))).where(and(eq(agentDelegationDevices.workspaceId, workspaceId), eq(agentDelegationDevices.delegationId, delegationId)))
    // Phones on other PCs may belong to the same grant; each command is checked against its own PC.
    if (!devices.some(device => device.bridgeId === bridgeId)) throw new NativeConnectorUnavailableError('Connector not approved by delegation')
  }
  return {
    async issue(token: string, selected: NativeMobileSession, now = Date.now()) {
      const supplied = nativeSessionSchema.parse(selected)
      return authenticated(token, async (tx, context, delegationId) => {
        if (context.workspaceId !== supplied.workspaceId) throw new NativeAuthError('Native client workspace mismatch')
        await connector(tx, supplied, now)
        await approvedBridge(tx, context.workspaceId, delegationId, supplied.bridgeId)
        const [grant] = await tx.select({ expiresAt: agentDelegations.expiresAt }).from(agentDelegations).where(and(eq(agentDelegations.workspaceId, context.workspaceId), eq(agentDelegations.id, delegationId)))
        if (!grant || !Number.isFinite(Date.parse(grant.expiresAt)) || Date.parse(grant.expiresAt) <= now) throw new NativeAuthError('Native delegation unavailable')
        // Existing delegation lock serializes per-user session allocation across app instances.
        const open = await tx.select({ id: nativeMcpClientSessions.id }).from(nativeMcpClientSessions)
          .where(and(eq(nativeMcpClientSessions.workspaceId, context.workspaceId), eq(nativeMcpClientSessions.delegationId, delegationId), isNull(nativeMcpClientSessions.revokedAt), gt(nativeMcpClientSessions.expiresAt, new Date(now).toISOString())))
          .orderBy(desc(nativeMcpClientSessions.createdAt))
        const surplus = open.slice(MAX_CLIENT_SESSIONS - 1).map(row => row.id)
        if (surplus.length) await tx.update(nativeMcpClientSessions).set({ revokedAt: new Date(now).toISOString() }).where(and(eq(nativeMcpClientSessions.workspaceId, context.workspaceId), inArray(nativeMcpClientSessions.id, surplus)))
        const handle = `nmcp_${randomBytes(32).toString('base64url')}`
        const expiresAt = grant.expiresAt
        const [record] = await tx.insert(nativeMcpClientSessions).values({ id: nanoid(), workspaceId: context.workspaceId, connectorSessionId: supplied.sessionId, delegationId, identityId: context.principal.identityId, accessTokenHash: hash(token), handleHash: hash(handle), expiresAt }).returning()
        return { handle, clientSessionId: record.id, connectorSession: supplied }
      }, now)
    },
    async resolve(token: string, handle: string, now = Date.now()) {
      return authenticated(token, async (tx, context, delegationId) => {
        if (!pattern.test(handle)) return null
        const [row] = await tx.select().from(nativeMcpClientSessions).where(and(eq(nativeMcpClientSessions.workspaceId, context.workspaceId), eq(nativeMcpClientSessions.handleHash, hash(handle)), eq(nativeMcpClientSessions.delegationId, delegationId), eq(nativeMcpClientSessions.identityId, context.principal.identityId)))
        if (!row || row.revokedAt || !(Date.parse(row.expiresAt) > now)) return null
        const [selected] = await tx.select().from(nativeMobileSessions).where(and(eq(nativeMobileSessions.workspaceId, context.workspaceId), eq(nativeMobileSessions.id, row.connectorSessionId)))
        if (!selected) throw new NativeConnectorUnavailableError('Native connector session unavailable')
        const activeRow = await resolveLiveConnectorSession(tx, selected, now)
        const bound = nativeSessionSchema.parse({ workspaceId: activeRow.workspaceId, bridgeId: activeRow.bridgeId, generation: activeRow.generation, sessionId: activeRow.id, catalogDigest: activeRow.catalogDigest, expiresAt: activeRow.expiresAt })
        await connector(tx, bound, now)
        await approvedBridge(tx, context.workspaceId, delegationId, bound.bridgeId)
        return { clientSessionId: row.id, connectorSession: bound }
      }, now)
    },
    async revoke(token: string, handle: string, now = Date.now()) {
      if (!pattern.test(handle)) throw new Error('Invalid native client session')
      await authenticated(token, async (tx, context, delegationId) => {
        await tx.update(nativeMcpClientSessions).set({ revokedAt: new Date(now).toISOString() }).where(and(eq(nativeMcpClientSessions.workspaceId, context.workspaceId), eq(nativeMcpClientSessions.handleHash, hash(handle)), eq(nativeMcpClientSessions.delegationId, delegationId), eq(nativeMcpClientSessions.identityId, context.principal.identityId)))
      }, now)
    },
  }
}
