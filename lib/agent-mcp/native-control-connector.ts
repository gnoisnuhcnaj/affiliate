import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { nativeMobileSessions, workspaceBridges, workspaceDevices } from '@/db/schema'
import type { VerifiedWorkspacePrincipal } from '@/lib/workspaces/context'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import { readDelegatedDevices } from '@/lib/agent-auth/delegations'
import { AGENT_CONTROL_SCOPE } from '@/lib/agent-auth/contract'
import { nativeSessionSchema, type NativeMobileSession } from '@/connector/protocol/native-mobile-session'
import { NativeConnectorUnavailableError } from './native-client-sessions'

type Transaction = <T>(run: (tx: DbConnection) => Promise<T>) => Promise<T>

/** Exact delegated connector selection. The client never names a session: the single live
 * connector session must belong to this delegation's approved devices and one bridge.
 * Zero or multiple candidates are rejected rather than choosing an arbitrary one.
 * All reads run inside the caller's workspace-scoped transaction so RLS applies to the
 * restricted runtime role.
 */
export async function selectNativeConnector(
  db: DbConnection,
  principal: VerifiedWorkspacePrincipal,
  workspaceId: string,
  delegationId: string,
  origin: string,
  options: { now?: number; transaction?: Transaction } = {},
): Promise<NativeMobileSession> {
  const now = options.now ?? Date.now()
  const transaction: Transaction = options.transaction ?? (run => withWorkspaceTransaction(db, principal, workspaceId, run))
  return transaction(async tx => {
    const approved = await readDelegatedDevices(tx, principal, workspaceId, delegationId, origin, now, AGENT_CONTROL_SCOPE)
    if (!approved.length) throw new NativeConnectorUnavailableError('No delegated native connector session')
    const deviceIds = approved.map(device => device.deviceId)
    const devices = await tx.select({ id: workspaceDevices.id, bridgeId: workspaceDevices.bridgeId }).from(workspaceDevices)
      .where(and(eq(workspaceDevices.workspaceId, workspaceId), inArray(workspaceDevices.id, deviceIds)))
    if (devices.length !== deviceIds.length) throw new NativeConnectorUnavailableError('Delegated device outside workspace')
    const onlineDeviceIds = new Set(approved.filter(device => device.online).map(device => device.deviceId))
    const onlineBridges = new Set(devices.filter(device => onlineDeviceIds.has(device.id)).map(device => device.bridgeId))
    const candidateBridges = onlineBridges.size > 0 ? onlineBridges : new Set(devices.map(device => device.bridgeId))
    if (candidateBridges.size !== 1) throw new NativeConnectorUnavailableError('Ambiguous delegated native connector session')
    const [bridgeId] = [...candidateBridges]
    const rows = await tx.select({
      id: nativeMobileSessions.id, workspaceId: nativeMobileSessions.workspaceId, bridgeId: nativeMobileSessions.bridgeId,
      generation: nativeMobileSessions.generation, catalogDigest: nativeMobileSessions.catalogDigest,
      expiresAt: nativeMobileSessions.expiresAt,
    }).from(nativeMobileSessions)
      .innerJoin(workspaceBridges, and(eq(workspaceBridges.workspaceId, nativeMobileSessions.workspaceId), eq(workspaceBridges.id, nativeMobileSessions.bridgeId)))
      .where(and(
        eq(nativeMobileSessions.workspaceId, workspaceId),
        eq(nativeMobileSessions.bridgeId, bridgeId),
        sql`${nativeMobileSessions.revokedAt} is null`,
        sql`${workspaceBridges.revokedAt} is null`,
        sql`${workspaceBridges.generation} = ${nativeMobileSessions.generation}`,
        sql`${nativeMobileSessions.expiresAt}::timestamptz > ${new Date(now).toISOString()}::timestamptz`,
      )).limit(2)
    if (rows.length !== 1) throw new NativeConnectorUnavailableError(rows.length === 0 ? 'No delegated native connector session' : 'Ambiguous delegated native connector session')
    return nativeSessionSchema.parse({ workspaceId: rows[0].workspaceId, bridgeId: rows[0].bridgeId, generation: rows[0].generation, sessionId: rows[0].id, catalogDigest: rows[0].catalogDigest, expiresAt: rows[0].expiresAt })
  })
}

export const nativeControlWorkspaceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
