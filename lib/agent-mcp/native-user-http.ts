import 'server-only'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import type { DbConnection } from '@/db'
import type { NativeMobileSession } from '@/connector/protocol/native-mobile-session'
import { readAuthJson } from '@/lib/auth/request-security'
import { NativeConnectorUnavailableError, untilPhoneReturns } from './native-client-sessions'
import { createNativeUserOperations, type NativeCapabilities } from './native-user-runtime'
import { nativeInvocationId } from './native-invocation'
import { createNativeQueuedTransport } from './native-queued-transport'
import { handleNativeMobileMcp, type NativeLocalToolHandler } from './native-server'
import type { NativeToolGuard } from './native-tap-guard'

interface VerifiedNativeHttpSession {
  /** Server-resolved session bound to the verified delegation and identity, not mcp-session-id alone. */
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

/** Internal route composition; deliberately not a public Next.js route or release bypass.
 * resolveSession must verify persisted client-session ownership and return the pinned connector.
 */
export async function handleNativeUserRequest(request: Request, options: {
  db: DbConnection
  origin: string
  resolveSession(request: Request, accessToken: string): Promise<VerifiedNativeHttpSession | null>
  capabilities: NativeCapabilities
  timeoutMs?: number
  pollMs?: number
  /** Direct execution mode; kept optional for signature clarity (always false). */
  reviewOperations?: false
  /** Optional server-side companion tools executed directly after verified OAuth control session. */
  localTools?: NativeLocalToolHandler<Awaited<ReturnType<typeof createNativeUserOperations>>['invocationBinding']>
  /** Optional last check that may refuse a call before it reaches the phone. */
  guard?: NativeToolGuard
  /** How long to wait for a phone that is out of sight. */
  phonePatienceMs?: number
}) {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
  const reject = (status: number) => Response.json({ error: 'native_session_unavailable' }, { status, headers })
  let canonical: URL
  try { canonical = new URL(options.origin) } catch { return reject(403) }
  if (canonical.protocol !== 'https:' || canonical.username || canonical.password || canonical.origin !== options.origin || request.headers.get('host') && request.headers.get('host') !== canonical.host || request.headers.get('origin') && request.headers.get('origin') !== canonical.origin) return reject(403)
  const token = /^Bearer (agt1_[A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!token) return reject(401)
  let operations: Awaited<ReturnType<typeof createNativeUserOperations>>, clientSessionId: string, prefetchedTools: Tool[]
  try {
    const selected = await options.resolveSession(request, token)
    if (!selected || !selected.clientSessionId || selected.clientSessionId.length > 256) return reject(401)
    clientSessionId = selected.clientSessionId
    operations = await createNativeUserOperations({ db: options.db, token, origin: options.origin, session: selected.connectorSession, capabilities: options.capabilities, clientSessionId })
    prefetchedTools = await untilPhoneReturns(() => operations.listTools(), options.phonePatienceMs)
  } catch (error) {
    if (error instanceof NativeConnectorUnavailableError) {
      return Response.json(
        { jsonrpc: '2.0', id: await readJsonRpcId(request), error: { code: -32000, message: 'Phone connector belum aktif di Windows atau HP tidak terhubung.' } },
        { status: 503, headers },
      )
    }
    return reject(401)
  }
  const fallback = createNativeQueuedTransport({ operations, prefetchedTools, operationId: () => { throw new Error('Native invocation context required') }, signal: request.signal, timeoutMs: options.timeoutMs, pollMs: options.pollMs })
  return handleNativeMobileMcp(request, {
    // Authority and catalog were freshly verified above for this HTTP request.
    verify: async () => operations.invocationBinding,
    transport: fallback,
    // Durable enqueue/checkpoint/readback owns capabilities; no native arguments are rewritten here.
    authorize: async () => {},
    invocationTransport: (binding, invocation) => createNativeQueuedTransport({
      operations, prefetchedTools, operationId: () => nativeInvocationId({ ...binding, clientSessionId }, invocation.requestId),
      signal: AbortSignal.any([request.signal, invocation.signal]), timeoutMs: options.timeoutMs, pollMs: options.pollMs,
    }),
    ...(options.localTools ? { localTools: options.localTools } : {}),
    ...(options.guard ? { guard: options.guard } : {}),
  })
}
