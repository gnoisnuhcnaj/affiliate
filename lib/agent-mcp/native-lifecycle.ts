import 'server-only'
import { InitializeRequestSchema, LATEST_PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js'
import type { NativeMobileSession } from '@/connector/protocol/native-mobile-session'
import { NativeAuthError, untilPhoneReturns, type createNativeClientSessionStore } from './native-client-sessions'
import { readAuthJson } from '@/lib/auth/request-security'

type SessionStore = ReturnType<typeof createNativeClientSessionStore>

export interface VerifiedNativeSession {
  clientSessionId: string
  connectorSession: NativeMobileSession
}

async function readJsonRpcId(request: Request): Promise<string | number | null> {
  if (request.method !== 'POST') return null
  try {
    const parsed = await readAuthJson(request, 65_536)
    if (parsed && typeof parsed === 'object' && 'id' in parsed && (typeof parsed.id === 'string' || (typeof parsed.id === 'number' && Number.isSafeInteger(parsed.id)))) {
      return parsed.id
    }
  } catch {
    // Ignore malformed bodies while building a 503 JSON-RPC error.
  }
  return null
}

/** Standard session lifecycle around the stateless native request adapter. The durable store
 * owns the opaque session, so app process recreation does not reset invocation identities.
 * This internal seam does not install a public route or select a connector from client JSON.
 */
export async function handleNativeLifecycle(request: Request, options: {
  origin: string
  store: SessionStore
  selectConnector(token: string): Promise<NativeMobileSession>
  /** Trusted server context only; never tool arguments or host-wide inventory. */
  initializationInstructions?(token: string, session: NativeMobileSession): Promise<string>
  dispatch(request: Request, verified: VerifiedNativeSession): Promise<Response>
  /** How long to wait for a phone that is out of sight. */
  phonePatienceMs?: number
}): Promise<Response> {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
  const reject = (status: number) => Response.json({ error: 'native_session_unavailable' }, { status, headers })
  const connectorUnavailable = (id: string | number | null) => Response.json(
    { jsonrpc: '2.0', id, error: { code: -32000, message: 'Phone connector belum aktif di Windows atau HP tidak terhubung.' } },
    { status: 503, headers },
  )
  let origin: URL
  try { origin = new URL(options.origin) } catch { return reject(403) }
  if (origin.protocol !== 'https:' || origin.origin !== options.origin || request.headers.get('origin') && request.headers.get('origin') !== origin.origin || request.headers.get('host') && request.headers.get('host') !== origin.host) return reject(403)
  const token = /^Bearer (agt1_[A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!token) return reject(401)
  if (!['POST', 'GET', 'DELETE'].includes(request.method)) return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST, DELETE' } })
  // JSON-response mode has no standalone SSE stream; GET is explicitly unsupported before handle checks.
  if (request.method === 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST, DELETE' } })
  const handle = request.headers.get('mcp-session-id')
  if (request.method === 'POST' && !handle) {
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) return reject(415)
    const body = await readAuthJson(request, 16_384)
    if (!body || typeof body !== 'object' || !('jsonrpc' in body) || body.jsonrpc !== '2.0' || !('id' in body) || !(typeof body.id === 'string' || typeof body.id === 'number' && Number.isSafeInteger(body.id))) return reject(400)
    const init = InitializeRequestSchema.safeParse(body)
    if (!init.success) return reject(400)
    const accept = request.headers.get('accept') ?? ''
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) return reject(406)
    try {
      const { selected, instructions } = await untilPhoneReturns(async () => {
        const selected = await options.selectConnector(token)
        return { selected, instructions: await options.initializationInstructions?.(token, selected) }
      }, options.phonePatienceMs)
      if (instructions !== undefined && Buffer.byteLength(instructions) > 16_384) return reject(503)
      const issued = await options.store.issue(token, selected)
      const requested = init.data.params.protocolVersion
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_PROTOCOL_VERSION
      return Response.json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion, ...(instructions === undefined ? {} : { instructions }), capabilities: { tools: {} }, serverInfo: { name: 'workspace-native-mobile-transport', version: '0.1.0' } } }, { headers: { ...headers, 'mcp-session-id': issued.handle } })
    } catch (error) {
      if (error instanceof NativeAuthError) return reject(401)
      return connectorUnavailable(body.id)
    }
  }
  if (!handle) return reject(400)
  let verified: VerifiedNativeSession | null
  try {
    verified = await untilPhoneReturns(() => options.store.resolve(token, handle), options.phonePatienceMs)
  } catch (error) {
    if (error instanceof NativeAuthError) return reject(401)
    return connectorUnavailable(await readJsonRpcId(request))
  }
  if (!verified) return reject(404)
  const version = request.headers.get('mcp-protocol-version') ?? '2025-03-26'
  if (!SUPPORTED_PROTOCOL_VERSIONS.includes(version)) return reject(400)
  if (request.method === 'DELETE') {
    try {
      await options.store.revoke(token, handle)
      return new Response(null, { status: 200, headers })
    } catch (error) {
      if (error instanceof NativeAuthError) return reject(401)
      return reject(503)
    }
  }
  return options.dispatch(request, verified)
}
