import { setTimeout as wait } from 'node:timers/promises'
import type { NativeMobileMcp } from './mobile-mcp-native'
import type { NativeMobileClaim } from '../protocol/native-mobile-session'
import { NativeLinkError, type NativeConnectorClient } from './native-connector-client'
import type { CommandStore } from './command-store'
import { executeNativeMobileCommand } from './native-mobile-executor'
import { assertNativeSession, nativeCatalogDigest, nativeValueDigest, nativeClaimProof, type NativeMobileSession } from '../protocol/native-mobile-session'

/** One native job per call. The host owns the persistent loop, stop control and process containment. */
export async function runNativeConnectorOnce(session: NativeMobileSession, deps: {
  client: NativeConnectorClient
  transport: Pick<NativeMobileMcp, 'listTools' | 'callTool'>
  store: CommandStore
  /** Trusted host-wide lock: native host tools and batch can affect multiple devices. */
  lock(): Promise<() => Promise<void>>
  /** Fresh trusted ownership plus real filesystem checks, not claim-supplied resource assertions. */
  authorizeResources(claim: NativeMobileClaim, signal: AbortSignal): Promise<void>
  signal: AbortSignal
  now?: () => number
  /** Pause between attempts to hand over a finished result. */
  resendDelayMs?: number
}): Promise<{ status: 'idle' | 'acknowledged' }> {
  const now = deps.now ?? Date.now
  const bound = structuredClone(session)
  assertNativeSession(bound, bound, now())
  const tools = await deps.transport.listTools(async () => deps.signal.throwIfAborted(), deps.signal)
  if (nativeCatalogDigest(tools) !== bound.catalogDigest) throw new Error('Native catalog changed; new authenticated session required')
  const claim = await deps.client.poll(bound, deps.signal)
  if (!claim) return { status: 'idle' }
  assertNativeSession(claim.session, bound, now())
  if (!(Date.parse(claim.expiresAt) > now()) || Date.parse(claim.expiresAt) > Date.parse(bound.expiresAt) || nativeValueDigest(claim.command) !== claim.digest || !tools.some(tool => tool.name === claim.command.name)) throw new Error('Native claim expired or command/catalog binding mismatch')
  const proof = nativeClaimProof(claim)
  const ensureLive = () => {
    deps.signal.throwIfAborted()
    assertNativeSession(claim.session, bound, now())
    if (!(Date.parse(claim.expiresAt) > now())) throw new Error('Native claim expired')
  }
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(Math.max(1, Date.parse(claim.expiresAt) - now()))])
  await executeNativeMobileCommand({
    id: `native:${bound.workspaceId}:${bound.bridgeId}:${bound.generation}:${bound.sessionId}:${claim.jobId}`,
    fingerprint: nativeValueDigest(proof), name: claim.command.name, arguments: claim.command.arguments,
  }, {
    store: deps.store, lock: deps.lock, transport: deps.transport, signal,
    checkpoint: async () => {
      ensureLive()
      await deps.authorizeResources(structuredClone(claim), signal)
      ensureLive()
      await deps.client.checkpoint(proof, signal)
      ensureLive()
    },
    // The website may be restarting right now. Handing over the same result again is safe, because the
    // server keeps the first one; the phone action itself is never repeated.
    acknowledge: async result => {
      for (;;) {
        ensureLive()
        try { return void await deps.client.complete(proof, result, signal) } catch (error) {
          if (!(error instanceof NativeLinkError)) throw error
          await wait(deps.resendDelayMs ?? 2_000, undefined, { signal })
        }
      }
    },
  })
  return { status: 'acknowledged' }
}
