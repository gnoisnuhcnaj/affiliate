import 'server-only'
import { z } from 'zod'
import { prepareWorkspaceMobileCommand } from '@/connector/protocol/workspace-mobile-command'

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const sessionSchema = z.strictObject({
  workspaceId: id,
  delegationId: id,
  deviceId: id,
  bridgeGeneration: z.number().int().positive(),
  expiresAt: z.number().int().positive(),
})
type Session = z.infer<typeof sessionSchema>

/** Compile an operator-approved staging manifest, not a plan supplied by the agent.
 * The adapter must pass fresh DB-derived identity and generation; this does not replace
 * grant/lease/revocation checks, or the durable ledger that consumes an operation.
 */
export function compileMobileAcceptancePolicy(input: Session, commands: readonly unknown[], issuedAt: number) {
  const session = sessionSchema.parse(input)
  if (!Number.isSafeInteger(issuedAt) || session.expiresAt <= issuedAt || session.expiresAt - issuedAt > 300_000 || commands.length < 1 || commands.length > 100) {
    throw new Error('Invalid acceptance session window or command count')
  }
  const approved = new Map<string, string>()
  const tools = new Set<ReturnType<typeof prepareWorkspaceMobileCommand>['tool']>()
  for (const input of commands) {
    const command = prepareWorkspaceMobileCommand(input)
    if (command.deviceId !== session.deviceId || approved.has(command.operationId)) throw new Error('Invalid acceptance manifest target or duplicate operation')
    approved.set(command.operationId, command.digest)
    tools.add(command.tool)
  }
  return {
    tools: Object.freeze([...tools]),
    delegationId: session.delegationId,
    operationOrder: Object.freeze([...approved.keys()]),
    matchesGrant(workspaceId: string, delegationId: string, now: number) {
      return workspaceId === session.workspaceId && delegationId === session.delegationId &&
        Number.isSafeInteger(now) && now >= issuedAt && now < session.expiresAt
    },
    authorize(commandInput: unknown, context: Omit<Session, 'expiresAt'>, now: number) {
      if (!Number.isSafeInteger(now) || now < issuedAt || now >= session.expiresAt ||
          context.workspaceId !== session.workspaceId || context.delegationId !== session.delegationId ||
          context.deviceId !== session.deviceId || context.bridgeGeneration !== session.bridgeGeneration) {
        throw new Error('Acceptance session unavailable')
      }
      const command = prepareWorkspaceMobileCommand(commandInput)
      if (command.deviceId !== session.deviceId || approved.get(command.operationId) !== command.digest) throw new Error('Command is not in the approved acceptance manifest')
      return { ...command, expiresAt: session.expiresAt }
    },
  }
}
