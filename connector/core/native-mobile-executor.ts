import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { CommandStore } from './command-store'

interface NativeExecution {
  /** Host-supplied durable job identity and binding; neither comes from native tool arguments. */
  id: string
  fingerprint: string
  name: string
  arguments: Record<string, unknown>
}
interface NativeExecutionDependencies {
  store: CommandStore
  /** Host/device-wide mutex resolved by the trusted caller, not an upstream annotation. */
  lock(): Promise<() => Promise<void>>
  transport: {
    callTool(name: string, args: Record<string, unknown>, authorize: () => Promise<void>, signal?: AbortSignal): Promise<CallToolResult>
  }
  /** Fresh server checkpoint immediately before native dispatch, including explicit confirmations. */
  checkpoint(): Promise<void>
  acknowledge(result: CallToolResult): Promise<void>
  signal: AbortSignal
}

/** Preserve native batch/host/artifact semantics. Never split, simulate or retry the native action.
 * A lost ACK remains uncertain: reconciliation may inspect receipts but must not replay this call.
 */
export async function executeNativeMobileCommand(command: NativeExecution, deps: NativeExecutionDependencies): Promise<CallToolResult> {
  deps.signal.throwIfAborted()
  if (!command.id || !/^[a-f0-9]{64}$/.test(command.fingerprint)) throw new Error('Invalid native execution identity')
  // Capture input before the asynchronous lock/checkpoint so authorization and dispatch agree.
  const { id, fingerprint, name } = command
  const args = structuredClone(command.arguments)
  const release = await deps.lock()
  let uncertain = false
  try {
    const prior = await deps.store.read(id)
    if (prior) {
      uncertain = prior.status !== 'acknowledged'
      throw new Error('Native execution receipt exists; reconcile without replay')
    }
    deps.signal.throwIfAborted()
    await deps.store.save(id, { version: 1, fingerprint, status: 'started' })
    const result = await deps.transport.callTool(name, args, async () => {
      if (uncertain) throw new Error('Native dispatch checkpoint repeated')
      deps.signal.throwIfAborted()
      await deps.checkpoint()
      deps.signal.throwIfAborted()
      uncertain = true
    }, deps.signal)
    // A transport must not silently skip the pre-dispatch checkpoint.
    if (!uncertain) throw new Error('Missing native dispatch checkpoint')
    deps.signal.throwIfAborted()
    await deps.acknowledge(result)
    await deps.store.save(id, { version: 1, fingerprint, status: 'acknowledged' })
    uncertain = false
    return result
  } finally { if (!uncertain) await release() }
}
