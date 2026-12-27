import 'server-only'
import { setTimeout as wait } from 'node:timers/promises'
import { CallToolResultSchema, type Tool } from '@modelcontextprotocol/sdk/types.js'
import type { NativeMobileMcp, AuthorizeNativeMobileCall } from '@/connector/core/mobile-mcp-native'
import { filterAvailableDevicesResult } from '@/connector/core/native-control-host'
import type { createNativeUserOperations } from './native-user-runtime'

const OUTCOMES = {
  not_sent: 'The phone did not carry out this command: the office PC did not pick it up in time. Check that the phone is still connected, then send it again.',
  unknown: 'Not confirmed: the phone may or may not have carried out this command. Take a screenshot first and do not replay it blindly.',
}
/** Tells the agent whether the phone may have acted. Holds no transport details, so it can be shown. */
export class NativeOutcomeError extends Error {
  constructor(outcome: keyof typeof OUTCOMES) {
    super(OUTCOMES[outcome])
    this.name = 'NativeOutcomeError'
  }
}

/** The host supplies a stable operation ID per intended invocation, outside native arguments.
 * Retrying a response read must reuse that ID; never derive one solely from tool arguments.
 */
export function createNativeQueuedTransport(options: {
  operations: Pick<Awaited<ReturnType<typeof createNativeUserOperations>>, 'listTools' | 'enqueue' | 'readResult'> &
    Partial<Pick<Awaited<ReturnType<typeof createNativeUserOperations>>, 'readDelegatedSerials' | 'withdraw'>>
  operationId(): string
  signal: AbortSignal
  timeoutMs?: number
  pollMs?: number
  /** Request-scoped catalog snapshot already verified for this HTTP call to avoid repeated DB/decrypt reads. */
  prefetchedTools?: readonly Tool[]
}): Pick<NativeMobileMcp, 'listTools' | 'callTool'> {
  const timeoutMs = options.timeoutMs ?? 120_000, pollMs = options.pollMs ?? 500
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 1_800_000 || !Number.isSafeInteger(pollMs) || pollMs < 1 || pollMs > 10_000) throw new Error('Invalid native wait budget')
  return {
    async listTools(authorize, signal) {
      const active = AbortSignal.any([options.signal, ...(signal ? [signal] : [])])
      active.throwIfAborted()
      await authorize()
      active.throwIfAborted()
      if (options.prefetchedTools) return structuredClone([...options.prefetchedTools])
      return options.operations.listTools()
    },
    async callTool(name: string, args: Record<string, unknown>, authorize: AuthorizeNativeMobileCall, signal) {
      const active = AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])])
      active.throwIfAborted()
      const input = structuredClone(args)
      const tools = options.prefetchedTools ? [...options.prefetchedTools] : await options.operations.listTools()
      const tool = tools.find(entry => entry.name === name)
      if (!tool) throw new Error('Tool not discovered in native connector session')
      // Policy receives a separate copy so it cannot mutate the queued native arguments.
      await authorize({ tool: structuredClone(tool), arguments: structuredClone(input) })
      active.throwIfAborted()
      const operationId = options.operationId()
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(operationId)) throw new Error('Stable native operation identity required')
      const queued = await options.operations.enqueue(operationId, { name, arguments: input })
      try {
        for (;;) {
          active.throwIfAborted()
          const state = await options.operations.readResult(queued.operationId)
          active.throwIfAborted()
          if (!state || state.id !== queued.id) throw new Error('Native operation identity changed; do not replay')
          if (['completed', 'failed'].includes(state.status) && state.result) {
            const parsed = CallToolResultSchema.parse(state.result)
            if (name === 'mobile_list_available_devices' && options.operations.readDelegatedSerials) {
              const delegatedSerials = await options.operations.readDelegatedSerials()
              active.throwIfAborted()
              return filterAvailableDevicesResult(parsed, delegatedSerials)
            }
            return parsed
          }
          // Only a command that was never dispatched ends up cancelled.
          if (state.status === 'cancelled') throw new NativeOutcomeError('not_sent')
          if (state.status === 'unknown') throw new NativeOutcomeError('unknown')
          await wait(pollMs, undefined, { signal: active })
        }
      } catch (error) {
        if (!active.aborted || error instanceof NativeOutcomeError) throw error
        const withdrawn = await options.operations.withdraw?.(queued.operationId).catch(() => false)
        throw new NativeOutcomeError(withdrawn ? 'not_sent' : 'unknown')
      }
    },
  }
}
