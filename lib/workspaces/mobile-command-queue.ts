import 'server-only'
import { and, eq, isNull } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { workspaceBridges, workspaceDevices, workspaceMobileCommands } from '@/db/schema'
import { withAgentAccessToken } from '@/lib/agent-auth/access-tokens'
import { AGENT_CONTROL_SCOPE } from '@/lib/agent-auth/contract'
import { resolveAgentCredential } from '@/lib/agent-auth/runtime'
import { prepareWorkspaceMobileCommand } from '@/connector/protocol/workspace-mobile-command'
import { decryptSecret, encryptSecret } from '@/lib/crypto'
import { commandResultSchema } from '@/connector/core/mobile-command'
import type { compileMobileAcceptancePolicy } from './mobile-acceptance-policy'
import { withWorkspaceTransaction } from './transaction'

/** Staging-only durable admission. A stored command is not a dispatch authorization. */
export async function queueWorkspaceMobileCommand(db: DbConnection, origin: string, token: string, policy: ReturnType<typeof compileMobileAcceptancePolicy>, input: unknown, clock = Date.now) {
  const inputCommand = prepareWorkspaceMobileCommand(input)
  const { principal, workspaceId } = await resolveAgentCredential(db, 'access', token)
  return withWorkspaceTransaction(db, principal, workspaceId, tx => withAgentAccessToken(tx, principal, workspaceId, token, origin, clock(), AGENT_CONTROL_SCOPE, async (scoped, delegationId, devices) => {
    const { deviceId, operationId } = inputCommand
    if (devices.length !== 1 || devices[0].deviceId !== deviceId) throw new Error('Device not approved for staging command')
    const [target] = await scoped.select({ bridgeGeneration: workspaceBridges.generation }).from(workspaceDevices)
      .innerJoin(workspaceBridges, and(eq(workspaceBridges.id, workspaceDevices.bridgeId), eq(workspaceBridges.workspaceId, workspaceDevices.workspaceId)))
      .where(and(eq(workspaceDevices.id, deviceId), eq(workspaceDevices.workspaceId, workspaceId), isNull(workspaceBridges.revokedAt)))
    if (!target) throw new Error('Staging target unavailable')
    const context = { workspaceId, delegationId, deviceId, bridgeGeneration: target.bridgeGeneration }
    const command = policy.authorize(input, context, clock())
    // The delegation advisory lock acquired by withAgentAccessToken serializes admission.
    const [existing] = await scoped.select({ id: workspaceMobileCommands.id, digest: workspaceMobileCommands.digest, bridgeGeneration: workspaceMobileCommands.bridgeGeneration, status: workspaceMobileCommands.status, resultEncrypted: workspaceMobileCommands.resultEncrypted })
      .from(workspaceMobileCommands).where(and(eq(workspaceMobileCommands.workspaceId, workspaceId), eq(workspaceMobileCommands.delegationId, delegationId), eq(workspaceMobileCommands.operationId, operationId)))
    if (existing) {
      if (existing.digest !== command.digest || existing.bridgeGeneration !== target.bridgeGeneration) throw new Error('Operation already bound to a different command')
      const result = (existing.status === 'completed' || existing.status === 'failed') && existing.resultEncrypted
        ? commandResultSchema.parse(JSON.parse(decryptSecret(existing.resultEncrypted))) : undefined
      return { jobId: existing.id, status: existing.status, result }
    }
    if (!devices[0].online) throw new Error('Device not online')
    const id = nanoid()
    await scoped.insert(workspaceMobileCommands).values({ id, ...context, operationId, tool: command.tool, digest: command.digest,
      argumentsEncrypted: encryptSecret(JSON.stringify(command.arguments)), expiresAt: new Date(command.expiresAt).toISOString(),
    })
    return { jobId: id, status: 'queued' as const }
  }))
}
