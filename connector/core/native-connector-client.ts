import { CallToolResultSchema, type Tool, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { nativeSessionSchema, nativeClaimSchema, nativeCatalogDigest, nativeProofSchema, assertNativeSession, nativeSessionOwnedBy, type NativeConnectorBinding, type NativeMobileSession, type NativeMobileProof } from '../protocol/native-mobile-session'

const bridgeCredentialSchema = z.string().regex(/^wbridge_([A-Za-z0-9_-]{21})_[A-Za-z0-9_-]{43}$/)

/** The website could not be reached or was briefly unavailable. The runner only lets this through
 * while nothing has been dispatched, so asking again later is always safe.
 */
export class NativeLinkError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'NativeLinkError'
  }
}

function trustedEndpoint(value: string): URL {
  const endpoint = new URL(value)
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error('Trusted HTTPS connector endpoint required')
  return endpoint
}

function createNativeHttp(endpoint: URL, credential: string, send: typeof fetch) {
  return async function post<T>(body: unknown, schema: z.ZodType<T>, signal: AbortSignal): Promise<T> {
    signal.throwIfAborted()
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
    const lost = (cause: unknown) => {
      signal.throwIfAborted()
      return new NativeLinkError('Native connector request failed', { cause })
    }
    const response = await send(endpoint, { method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', signal: deadline, headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch((error: unknown) => { throw lost(error) })
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      const message = `Native connector request rejected (HTTP ${response.status})`
      throw response.status >= 500 || response.status === 429 ? new NativeLinkError(message) : new Error(message)
    }
    const reader = response.body.getReader(), chunks: Uint8Array[] = []
    const abort = () => { void reader.cancel().catch(() => {}) }
    deadline.addEventListener('abort', abort, { once: true })
    let size = 0
    try {
      for (;;) {
        if (deadline.aborted) throw lost(deadline.reason)
        const part = await reader.read().catch((error: unknown) => { throw lost(error) })
        if (part.done) break
        size += part.value.byteLength
        if (size > 16 * 1024 * 1024) throw new Error('Native connector response exceeds budget')
        chunks.push(part.value)
      }
      if (deadline.aborted) throw lost(deadline.reason)
      return schema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    } finally { deadline.removeEventListener('abort', abort); await reader.cancel().catch(() => {}); reader.releaseLock() }
  }
}

function createClient(options: {
  endpoint: URL
  credential: string
  send: typeof fetch
  /** Fixed host-known binding. Control mode starts unbound and pins the server session instead. */
  binding: NativeConnectorBinding | null
  /** Control mode must prove the server session belongs to the bridge embedded in the credential. */
  credentialBridgeId: string | null
}) {
  let binding = options.binding ? structuredClone(options.binding) : null
  const post = createNativeHttp(options.endpoint, options.credential, options.send)
  function bound(session: NativeMobileSession) {
    if (!binding) throw new Error('Native connector session not registered')
    if (!nativeSessionOwnedBy(session, binding)) throw new Error('Native connector response scope mismatch')
    assertNativeSession(session, session)
  }
  return {
    async registerCatalog(tools: Tool[], signal: AbortSignal) {
      const catalogDigest = nativeCatalogDigest(tools)
      const registeredTools = structuredClone(tools)
      if (nativeCatalogDigest(registeredTools) !== catalogDigest) throw new Error('Native catalog changed during registration')
      const session = await post({ action: 'catalog', tools: registeredTools, catalogDigest }, nativeSessionSchema, signal)
      if (session.catalogDigest !== catalogDigest) throw new Error('Server returned a different native catalog')
      if (options.credentialBridgeId !== null && session.bridgeId !== options.credentialBridgeId) throw new Error('Native session bridge does not match connector credential')
      // Control mode has no host-known workspace/generation; the authenticated server reply pins them once.
      if (!binding) binding = { workspaceId: session.workspaceId, bridgeId: session.bridgeId, generation: session.generation }
      bound(session)
      return session
    },
    async poll(session: NativeMobileSession, signal: AbortSignal) {
      const expected = nativeSessionSchema.parse(session)
      bound(expected)
      const { claim } = await post({ action: 'poll', session: expected }, z.strictObject({ claim: nativeClaimSchema.nullable() }), signal)
      if (claim) assertNativeSession(claim.session, expected)
      return claim
    },
    async checkpoint(proof: NativeMobileProof, signal: AbortSignal) {
      bound(proof.session)
      await post({ action: 'checkpoint', proof: nativeProofSchema.parse(proof) }, z.strictObject({ ok: z.literal(true) }), signal)
    },
    async complete(proof: NativeMobileProof, result: CallToolResult, signal: AbortSignal) {
      bound(proof.session)
      await post({ action: 'complete', proof: nativeProofSchema.parse(proof), result: CallToolResultSchema.parse(result) }, z.strictObject({ ok: z.literal(true) }), signal)
    },
  }
}

/** Credential stays in the connector host; never part of the tool-facing native arguments. */
export function createNativeConnectorClient(options: { endpoint: string; credential: string; binding: NativeConnectorBinding; fetch?: typeof fetch }) {
  const endpoint = trustedEndpoint(options.endpoint)
  if (!options.credential || /[\s\x00-\x1f\x7f]/.test(options.credential) || options.credential.length > 512) throw new Error('Invalid connector credential')
  const binding = structuredClone(options.binding)
  if (!binding.workspaceId || !binding.bridgeId || !Number.isSafeInteger(binding.generation) || binding.generation < 1) throw new Error('Invalid native connector binding')
  return createClient({ endpoint, credential: options.credential, send: options.fetch ?? fetch, binding, credentialBridgeId: null })
}
export type NativeConnectorClient = ReturnType<typeof createNativeConnectorClient>

/** Control mode reuses the existing machine credential: the bridge is pinned from the credential,
 * while workspace/generation are accepted only from the first authenticated catalog reply.
 * No workspace is taken from local configuration or tool arguments.
 */
export function createNativeControlClient(options: { endpoint: string; credential: string; fetch?: typeof fetch }): NativeConnectorClient {
  const endpoint = trustedEndpoint(options.endpoint)
  const credentialBridgeId = bridgeCredentialSchema.parse(options.credential).slice(8, 29)
  return createClient({ endpoint, credential: options.credential, send: options.fetch ?? fetch, binding: null, credentialBridgeId })
}
