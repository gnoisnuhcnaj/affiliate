import 'server-only'
import { createHash } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { agentAccessTokens, agentTokenFamilies, workspaceDevices, nativeMcpClientSessions, nativeMobileSessions } from '@/db/schema'
import { resolveAgentCredential } from '@/lib/agent-auth/runtime'
import { readDelegatedDevices } from '@/lib/agent-auth/delegations'
import { AGENT_CONTROL_SCOPE } from '@/lib/agent-auth/contract'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import { createNativeDbOperations, type NativeAdmission } from '@/lib/workspaces/native-mobile-db'
import { nativeSessionSchema, type NativeMobileSession } from '@/connector/protocol/native-mobile-session'
import { NativeAuthError, NativeConnectorUnavailableError } from './native-client-sessions'

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const principalSchema = z.strictObject({ identityId: id, issuer: z.string().url(), subject: z.string().min(1), staffId: id, applicationId: id, realm: z.literal('staff') })
const authoritySchema = z.strictObject({ principal: principalSchema, delegationId: id, tokenHash: z.string().regex(/^[a-f0-9]{64}$/), clientSessionId: id.optional() })

/** Host-provided capability authorizer enforced under the active delegated session.
 * No tool-name allowlist or fake artifact argument is introduced at this seam.
 */
export type NativeCapabilities = (tx: DbConnection, input: {
  admission: NativeAdmission
  devices: readonly { id: string; serial: string; bridgeId: string }[]
  principal: z.infer<typeof principalSchema>
}, now: number) => Promise<void>

/**
 * Verifies an active `native_mcp_client_sessions` handle for both direct session bindings
 * and seamless ADR-0084 Plug-and-Play connector restarts where the initial connector session
 * shares the exact `(workspaceId, bridgeId, generation, catalogDigest)` with the active one.
 */
export async function verifyClientSessionSuccession(
  tx: DbConnection,
  input: {
    clientSessionId: string
    workspaceId: string
    delegationId: string
    identityId: string
    session: NativeMobileSession
  },
  now: number,
  errorMessage: string,
): Promise<void> {
  const [client] = await tx
    .select()
    .from(nativeMcpClientSessions)
    .where(
      and(
        eq(nativeMcpClientSessions.id, input.clientSessionId),
        eq(nativeMcpClientSessions.workspaceId, input.workspaceId),
        eq(nativeMcpClientSessions.delegationId, input.delegationId),
        eq(nativeMcpClientSessions.identityId, input.identityId),
      ),
    )
  if (!client || client.revokedAt || !(Date.parse(client.expiresAt) > now)) {
    throw new NativeAuthError(errorMessage)
  }
  if (client.connectorSessionId === input.session.sessionId) return
  const [initial] = await tx
    .select({
      bridgeId: nativeMobileSessions.bridgeId,
      generation: nativeMobileSessions.generation,
      catalogDigest: nativeMobileSessions.catalogDigest,
    })
    .from(nativeMobileSessions)
    .where(
      and(
        eq(nativeMobileSessions.workspaceId, input.workspaceId),
        eq(nativeMobileSessions.id, client.connectorSessionId),
      ),
    )
  if (
    !initial ||
    initial.bridgeId !== input.session.bridgeId ||
    initial.generation !== input.session.generation ||
    initial.catalogDigest !== input.session.catalogDigest
  ) {
    throw new NativeAuthError(errorMessage)
  }
}

/** Suitable for BOTH enqueue and machine checkpoint/result reads inside scoped transactions.
 * Stored authority contains only a token hash and exact identity binding, never a bearer token.
 */
export function nativeGrantAuthorizer(origin: string, capabilities: NativeCapabilities) {
  return async (tx: DbConnection, admission: NativeAdmission, now: number): Promise<void> => {
    const authority = authoritySchema.parse(admission.authority)
    const workspaceId = admission.session.workspaceId
    const [access] = await tx.select().from(agentAccessTokens).where(and(eq(agentAccessTokens.workspaceId, workspaceId), eq(agentAccessTokens.tokenHash, authority.tokenHash)))
    if (!access || access.revokedAt || access.delegationId !== authority.delegationId || !(Date.parse(access.expiresAt) > now)) throw new NativeAuthError('Native user credential revoked or expired')
    if (access.familyId) {
      const [family] = await tx.select().from(agentTokenFamilies).where(and(eq(agentTokenFamilies.workspaceId, workspaceId), eq(agentTokenFamilies.id, access.familyId)))
      if (!family || family.revokedAt || family.delegationId !== authority.delegationId || !(Date.parse(family.expiresAt) > now)) throw new NativeAuthError('Native user token family revoked or expired')
    }
    if (authority.clientSessionId) {
      await verifyClientSessionSuccession(
        tx,
        {
          clientSessionId: authority.clientSessionId,
          workspaceId,
          delegationId: authority.delegationId,
          identityId: authority.principal.identityId,
          session: admission.session,
        },
        now,
        'Native client session revoked or expired',
      )
    }
    // This rechecks IAM, page permission, client and grant under the existing grant lock.
    let approved: Awaited<ReturnType<typeof readDelegatedDevices>>
    try {
      approved = await readDelegatedDevices(tx, authority.principal, workspaceId, authority.delegationId, origin, now, AGENT_CONTROL_SCOPE)
    } catch (error) {
      throw new NativeAuthError(error instanceof Error ? error.message : 'Native delegation unavailable')
    }
    const onlineApproved = approved.filter(device => device.online)
    if (onlineApproved.length === 0) throw new NativeConnectorUnavailableError('Native delegated device unavailable')
    const devices = []
    for (const entry of onlineApproved) {
      const [device] = await tx.select({ id: workspaceDevices.id, serial: workspaceDevices.serial, bridgeId: workspaceDevices.bridgeId }).from(workspaceDevices).where(and(eq(workspaceDevices.id, entry.deviceId), eq(workspaceDevices.workspaceId, workspaceId)))
      if (device && device.bridgeId === admission.session.bridgeId) {
        devices.push(device)
      }
    }
    if (devices.length === 0) throw new NativeConnectorUnavailableError('Native grant bound to another bridge')
    if (admission.command.arguments.device !== undefined && !devices.some(device => device.serial === admission.command.arguments.device)) throw new Error('Native device is not delegated')
    await capabilities(tx, { admission, devices, principal: authority.principal }, now)
  }
}

/** Admission for the tool-facing website process, not the machine credential handler.
 * Its runtime pool needs reviewed grants on native tables AND existing OAuth/IAM data.
 */
export async function createNativeUserOperations(input: {
  db: DbConnection; token: string; origin: string; session: NativeMobileSession
  capabilities: NativeCapabilities; now?: () => number; clientSessionId?: string
}) {
  const session = nativeSessionSchema.parse(input.session)
  let context: Awaited<ReturnType<typeof resolveAgentCredential>>
  try {
    context = await resolveAgentCredential(input.db, 'access', input.token)
  } catch (error) {
    throw new NativeAuthError(error instanceof Error ? error.message : 'Native credential unavailable')
  }
  if (context.workspaceId !== session.workspaceId) throw new NativeAuthError('Native user workspace mismatch')
  const authority = authoritySchema.parse({ principal: context.principal, delegationId: context.delegationId, tokenHash: createHash('sha256').update(input.token).digest('hex'), ...(input.clientSessionId ? { clientSessionId: input.clientSessionId } : {}) })
  const authorize = nativeGrantAuthorizer(input.origin, input.capabilities)
  const operations = createNativeDbOperations({
    scope: { workspaceId: session.workspaceId, bridgeId: session.bridgeId, generation: session.generation }, now: input.now,
    transaction: run => withWorkspaceTransaction(input.db, context.principal, session.workspaceId, tx => run(tx)),
    authorize,
  })
  const verifyAndReadDelegatedSerials = async (): Promise<string[]> =>
    withWorkspaceTransaction(input.db, context.principal, session.workspaceId, async tx => {
      const now = (input.now ?? Date.now)()
      const [access] = await tx.select().from(agentAccessTokens).where(and(eq(agentAccessTokens.workspaceId, session.workspaceId), eq(agentAccessTokens.tokenHash, authority.tokenHash)))
      if (!access || access.revokedAt || access.delegationId !== authority.delegationId || !(Date.parse(access.expiresAt) > now)) throw new NativeAuthError('Native user credential unavailable')
      if (access.familyId) {
        const [family] = await tx.select().from(agentTokenFamilies).where(and(eq(agentTokenFamilies.workspaceId, session.workspaceId), eq(agentTokenFamilies.id, access.familyId)))
        if (!family || family.revokedAt || family.delegationId !== authority.delegationId || !(Date.parse(family.expiresAt) > now)) throw new NativeAuthError('Native user token family unavailable')
      }
      if (authority.clientSessionId) {
        await verifyClientSessionSuccession(
          tx,
          {
            clientSessionId: authority.clientSessionId,
            workspaceId: session.workspaceId,
            delegationId: authority.delegationId,
            identityId: context.principal.identityId,
            session,
          },
          now,
          'Native client session unavailable',
        )
      }
      let approved: Awaited<ReturnType<typeof readDelegatedDevices>>
      try {
        approved = await readDelegatedDevices(tx, context.principal, session.workspaceId, context.delegationId, input.origin, now, AGENT_CONTROL_SCOPE)
      } catch (error) {
        throw new NativeAuthError(error instanceof Error ? error.message : 'Native delegation unavailable')
      }
      const onlineApproved = approved.filter(device => device.online)
      if (onlineApproved.length === 0) throw new NativeConnectorUnavailableError('Native delegated device unavailable')
      const serials = new Set<string>()
      for (const entry of onlineApproved) {
        const [device] = await tx.select({ bridgeId: workspaceDevices.bridgeId, serial: workspaceDevices.serial }).from(workspaceDevices).where(and(eq(workspaceDevices.workspaceId, session.workspaceId), eq(workspaceDevices.id, entry.deviceId)))
        if (device && device.bridgeId === session.bridgeId) {
          serials.add(device.serial)
        }
      }
      if (serials.size === 0) throw new NativeConnectorUnavailableError('Native grant bound to another bridge')
      return [...serials].sort()
    })
  return {
    invocationBinding: Object.freeze({ workspaceId: context.workspaceId, identityId: context.principal.identityId, delegationId: context.delegationId, connectorSessionId: session.sessionId }),
    async listTools() {
      // Catalog reads check the active access token and grant; client session is bound to
      // delegation+identity (not pinned to initial accessTokenHash) so refresh rotation stays seamless.
      await verifyAndReadDelegatedSerials()
      try {
        return await operations.readCatalog(session)
      } catch (error) {
        throw new NativeConnectorUnavailableError(error instanceof Error ? error.message : 'Native connector catalog unavailable')
      }
    },
    async readDelegatedSerials() { return verifyAndReadDelegatedSerials() },
    async enqueue(operationId: string, command: unknown) { return operations.enqueue(session, operationId, command, authority) },
    async withdraw(operationId: string) { return operations.withdraw(session, operationId) },
    async readResult(operationId: string) { return operations.readResult(session, operationId, authority) },
  }
}
