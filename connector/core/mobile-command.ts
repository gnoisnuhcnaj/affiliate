import { createHash } from 'node:crypto'
import { z } from 'zod'
import { assertDeviceCommandReady } from '../protocol/mobile-tools'
import type { CommandStore } from './command-store'
import type { MobileReadScope } from './mobile-mcp'

const resultSchema = z.object({ isError: z.boolean().optional(), content: z.array(z.object({ type: z.literal('text'), text: z.string().max(262_144) }).strict()).max(8) }).passthrough()
export type MobileCommandResult = { isError?: boolean; content: Array<{ type: 'text'; text: string } | { type: 'image'; mimeType: 'image/png' | 'image/jpeg'; data: string }> }
export const commandResultSchema = z.object({ isError: z.boolean().optional(), content: z.array(z.discriminatedUnion('type', [z.object({ type: z.literal('text'), text: z.string().max(262_144) }).strict(), z.object({ type: z.literal('image'), mimeType: z.enum(['image/png', 'image/jpeg']), data: z.string().max(2_796_204) }).strict()])).max(8) }).passthrough()
type Invoke = (name: string, args: unknown, scope: MobileReadScope, signal?: AbortSignal) => Promise<unknown>
type Options = { id: string; fingerprint: string; scope: MobileReadScope; signal: AbortSignal; store: CommandStore; invoke: Invoke }

/** The caller holds the single device mutex for the entire command, including every batch step. */
export async function executeMobileCommand(name: string, input: unknown, options: Options): Promise<MobileCommandResult> {
  const args = assertDeviceCommandReady(name, input)
  if (name !== 'mobile_batch_commands') return commandResultSchema.parse(await options.invoke(name, args, options.scope, options.signal))
  const steps = [...args.steps as Array<{ name: string; arguments: Record<string, unknown> }>]
  const commandCount = steps.length
  if (args.listElementsAtEnd) steps.push({ name: 'mobile_list_elements_on_screen', arguments: { format: 'text' } })
  const content: string[] = []
  let isError = false, total = 0, stopCommands = false
  for (const [index, step] of steps.entries()) {
    if (stopCommands && index < commandCount) continue
    options.signal.throwIfAborted()
    await options.scope.authorize()
    const id = `${options.id}/step/${index}`
    if (await options.store.read(id)) throw new Error('Batch receipt exists; reconcile without replay')
    const fingerprint = createHash('sha256').update(`${options.fingerprint}/${index}`).digest('hex')
    await options.store.save(id, { version: 1, fingerprint, status: 'started' })
    options.signal.throwIfAborted()
    const result = resultSchema.parse(await options.invoke(step.name, step.arguments, options.scope, options.signal))
    const line = `Step ${index + 1} (${step.name})${result.isError ? ' failed' : ''}: ${result.content.map(item => item.text).join('\n')}`
    total += Buffer.byteLength(line) + 1
    if (total > 262_144) throw new Error('Batch result too large; do not replay')
    content.push(line)
    await options.store.save(id, { version: 1, fingerprint, status: 'acknowledged' })
    if (result.isError) {
      isError = true
      if (args.stopOnError !== false) stopCommands = true
    }
  }
  return { content: [{ type: 'text', text: content.join('\n') }], isError }
}
