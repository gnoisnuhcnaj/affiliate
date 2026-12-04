import { setTimeout } from 'node:timers/promises'
import { connectorDiagnostic } from './diagnostics'

/** The caller supplies ONE safe read operation. Never wrap a claim or screen operation. */
export async function recoverRead<T>(operation: () => Promise<T>, signal: AbortSignal, wait: (ms: number, signal: AbortSignal) => Promise<void> = async (ms, abort) => { await setTimeout(ms, undefined, { signal: abort }) }): Promise<T> {
  const delays = [1000, 3000]
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    try {
      const result = await operation()
      signal.throwIfAborted()
      return result
    } catch (error) {
      signal.throwIfAborted()
      if (!connectorDiagnostic(error).retryable || attempt >= delays.length) throw error
      await wait(delays[attempt], signal)
    }
  }
}
