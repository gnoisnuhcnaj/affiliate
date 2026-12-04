import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { agentDelegations, nativeMcpClientSessions, nativeMobileSessions, nativeResourceOwnerships, workspaceBridges } from '@/db/schema'
import { encryptSecret, decryptSecret } from '@/lib/crypto'
import { requireWorkspacePermission } from '@/lib/workspaces/access'
import type { VerifiedWorkspacePrincipal } from '@/lib/workspaces/context'
import type { NativeAdmission } from '@/lib/workspaces/native-mobile-db'
import { nativeSessionSchema, nativeValueDigest, assertNativeSession } from '@/connector/protocol/native-mobile-session'
import { enforceNativeResources, nativeResourceOwnershipSchema, type NativeResourceOwnership, type VerifyNativeFile } from '@/connector/core/native-resource-policy'
import type { NativeCapabilities } from './native-user-runtime'

const idPattern = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const authoritySchema = z.object({
  clientSessionId: idPattern,
  delegationId: idPattern,
  principal: z.object({ identityId: z.string().min(1) }),
})
function ownershipSession(value: NativeResourceOwnership) {
  return nativeSessionSchema.parse({ workspaceId: value.workspaceId, bridgeId: value.bridgeId, generation: value.generation, sessionId: value.sessionId, catalogDigest: value.catalogDigest, expiresAt: value.expiresAt })
}
function bound(input: NativeAdmission) {
  const admission = structuredClone(input)
  const session = nativeSessionSchema.parse(admission.session)
  const authority = authoritySchema.parse(admission.authority)
  return { admission, session, authority, authorityDigest: nativeValueDigest([session, admission.authority]) }
}
async function lock(tx: DbConnection, workspaceId: string, clientSessionId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`native-resource:${nativeValueDigest([workspaceId, clientSessionId])}`}))`)
}
async function validateNativeConsentBinding(tx: DbConnection, input: NativeAdmission, now: number): Promise<number> {
  const { session, authority } = bound(input)
  const scoped = await tx.execute(sql`select current_setting('app.workspace_id', true) as workspace_id`)
  const rows = ('rows' in scoped ? scoped.rows : scoped) as Array<{ workspace_id: string | null }>
  if (rows.length !== 1 || rows[0].workspace_id !== session.workspaceId) throw new Error('Scoped resource transaction required')
  const [client] = await tx.select().from(nativeMcpClientSessions).where(and(eq(nativeMcpClientSessions.workspaceId, session.workspaceId), eq(nativeMcpClientSessions.id, authority.clientSessionId)))
  if (!client || client.revokedAt || client.identityId !== authority.principal.identityId || client.delegationId !== authority.delegationId || client.connectorSessionId !== session.sessionId || !(Date.parse(client.expiresAt) > now)) throw new Error('Native resource client unavailable')
  const [connector] = await tx.select().from(nativeMobileSessions).where(and(eq(nativeMobileSessions.workspaceId, session.workspaceId), eq(nativeMobileSessions.id, session.sessionId)))
  if (!connector || connector.revokedAt) throw new Error('Native resource connector unavailable')
  assertNativeSession({ workspaceId: connector.workspaceId, bridgeId: connector.bridgeId, generation: connector.generation, sessionId: connector.id, catalogDigest: connector.catalogDigest, expiresAt: connector.expiresAt }, session, now)
  const [bridge] = await tx.select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt }).from(workspaceBridges).where(and(eq(workspaceBridges.workspaceId, session.workspaceId), eq(workspaceBridges.id, session.bridgeId)))
  if (!bridge || bridge.revokedAt || bridge.generation !== session.generation) throw new Error('Native resource bridge unavailable')
  const [grant] = await tx.select().from(agentDelegations).where(and(eq(agentDelegations.workspaceId, session.workspaceId), eq(agentDelegations.id, authority.delegationId)))
  if (!grant || grant.revokedAt || grant.identityId !== authority.principal.identityId || grant.scope !== 'devices:control' || !(Date.parse(grant.expiresAt) > now)) throw new Error('Native resource grant unavailable')
  return Math.min(Date.parse(client.expiresAt), Date.parse(session.expiresAt), Date.parse(grant.expiresAt))
}

/** Internal human permission registry, NOT proof a cloud reservation/file physically exists.
 * Call from an authenticated operator decision with host-provisioned cwd/resources, never an
 * agent-supplied ownership object. Local path/ACL and provider lifecycle verification remain mandatory.
 */
export async function saveNativeResourceOwnership(tx: DbConnection, principal: VerifiedWorkspacePrincipal, input: NativeAdmission, resources: NativeResourceOwnership, now = Date.now()) {
  const { admission, session, authority, authorityDigest } = bound(input)
  const ownership = nativeResourceOwnershipSchema.parse(structuredClone(resources))
  assertNativeSession(ownershipSession(ownership), session, now)
  const context = await requireWorkspacePermission(tx, principal, session.workspaceId, '/accounts', 'manage')
  if (context.identityId !== authority.principal.identityId) throw new Error('Native resources require the delegated human')
  await lock(tx, session.workspaceId, authority.clientSessionId)
  const expires = await validateNativeConsentBinding(tx, admission, now)
  const encoded = JSON.stringify(ownership)
  if (Buffer.byteLength(encoded) > 256 * 1024) throw new Error('Native resource registry exceeds budget')
  const ownershipDigest = nativeValueDigest(ownership)
  const [existing] = await tx.select().from(nativeResourceOwnerships).where(and(eq(nativeResourceOwnerships.workspaceId, session.workspaceId), eq(nativeResourceOwnerships.clientSessionId, authority.clientSessionId)))
  const values = { connectorSessionId: session.sessionId, identityId: context.identityId, authorityDigest, ownershipDigest, ownershipEncrypted: encryptSecret(encoded), expiresAt: new Date(expires).toISOString() }
  if (existing) {
    // Revocation is terminal for this client session; reconnect requires a new operator decision.
    if (existing.revokedAt || existing.authorityDigest !== authorityDigest || existing.identityId !== context.identityId || existing.connectorSessionId !== session.sessionId) throw new Error('Native resource registry withdrawn or bound differently')
    await tx.update(nativeResourceOwnerships).set(values).where(and(eq(nativeResourceOwnerships.workspaceId, session.workspaceId), eq(nativeResourceOwnerships.id, existing.id)))
    return { id: existing.id, ownershipDigest }
  }
  const [created] = await tx.insert(nativeResourceOwnerships).values({ id: nanoid(), workspaceId: session.workspaceId, clientSessionId: authority.clientSessionId, ...values }).returning()
  return { id: created.id, ownershipDigest }
}

export async function resolveNativeResourceOwnership(tx: DbConnection, input: NativeAdmission, now = Date.now()): Promise<NativeResourceOwnership> {
  const { admission, session, authority, authorityDigest } = bound(input)
  await lock(tx, session.workspaceId, authority.clientSessionId)
  await validateNativeConsentBinding(tx, admission, now)
  const [row] = await tx.select().from(nativeResourceOwnerships).where(and(eq(nativeResourceOwnerships.workspaceId, session.workspaceId), eq(nativeResourceOwnerships.clientSessionId, authority.clientSessionId)))
  if (!row || row.revokedAt || !(Date.parse(row.expiresAt) > now) || row.identityId !== authority.principal.identityId || row.connectorSessionId !== session.sessionId || row.authorityDigest !== authorityDigest) throw new Error('Native resource ownership missing or revoked')
  const ownership = nativeResourceOwnershipSchema.parse(JSON.parse(decryptSecret(row.ownershipEncrypted)))
  if (nativeValueDigest(ownership) !== row.ownershipDigest) throw new Error('Stored native resource ownership changed')
  assertNativeSession(ownershipSession(ownership), session, now)
  return ownership
}

export async function revokeNativeResourceOwnership(tx: DbConnection, principal: VerifiedWorkspacePrincipal, input: NativeAdmission, now = Date.now()): Promise<void> {
  const { admission, session, authority, authorityDigest } = bound(input)
  const context = await requireWorkspacePermission(tx, principal, session.workspaceId, '/accounts', 'manage')
  if (context.identityId !== authority.principal.identityId) throw new Error('Native resource owner mismatch')
  await lock(tx, session.workspaceId, authority.clientSessionId)
  await validateNativeConsentBinding(tx, admission, now)
  const [row] = await tx.select().from(nativeResourceOwnerships).where(and(eq(nativeResourceOwnerships.workspaceId, session.workspaceId), eq(nativeResourceOwnerships.clientSessionId, authority.clientSessionId), eq(nativeResourceOwnerships.authorityDigest, authorityDigest), eq(nativeResourceOwnerships.identityId, context.identityId)))
  if (!row) throw new Error('Native resource ownership unavailable')
  await tx.update(nativeResourceOwnerships).set({ revokedAt: new Date(now).toISOString() }).where(and(eq(nativeResourceOwnerships.workspaceId, session.workspaceId), eq(nativeResourceOwnerships.id, row.id)))
}

/** Reads stored resource permissions every time. Supply the REAL local verifier at the connector;
 * a server-only check cannot claim to have verified Windows files or provider ownership.
 */
export function persistedNativeResourcePolicy(verifyFile: VerifyNativeFile): NativeCapabilities {
  return async (tx, { admission }, now) => {
    const resources = await resolveNativeResourceOwnership(tx, admission, now)
    await enforceNativeResources(admission.session, admission.command, resources, verifyFile, now)
  }
}
