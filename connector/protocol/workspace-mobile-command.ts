import { createHash } from 'node:crypto'
import { z } from 'zod'
import { assertDeviceCommandReady, isMobileToolName, type MobileToolName } from './mobile-tools'

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const envelope = z.strictObject({
  deviceId: id,
  operationId: id,
  tool: z.custom<MobileToolName>(value => typeof value === 'string' && isMobileToolName(value)),
  arguments: z.unknown(),
})

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** Validation only. A trusted caller still has to authorize and resolve the target. */
export function prepareWorkspaceMobileCommand(input: unknown) {
  const command = envelope.parse(input)
  const args = assertDeviceCommandReady(command.tool, command.arguments)
  const digest = createHash('sha256').update(canonical([command.deviceId, command.tool, args])).digest('hex')
  return { ...command, arguments: args, digest }
}
