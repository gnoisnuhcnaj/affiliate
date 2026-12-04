import 'server-only'
import type { Tool, CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { readAuthJson } from '@/lib/auth/request-security'
import { nativeBridgeRequestSchema, nativeCatalogDigest, nativeSessionSchema, nativeClaimSchema, assertNativeSession, type NativeMobileSession, type NativeMobileClaim, type NativeMobileProof } from '@/connector/protocol/native-mobile-session'

export interface NativeConnectorScope { workspaceId: string; bridgeId: string; generation: number }
export interface NativeConnectorServices {
  /** Must resolve credential fresh; sessions are derived here, never from a body-provided workspace. */
  verify(request: Request): Promise<NativeConnectorScope | null>
  /** Must persist catalog/session atomically under the authenticated bridge lock. */
  registerCatalog(scope: NativeConnectorScope, tools: Tool[], digest: string): Promise<NativeMobileSession>
  poll(scope: NativeConnectorScope, session: NativeMobileSession): Promise<NativeMobileClaim | null>
  /** Must validate claim hash, lease, native host/device/file consent and atomically authorize dispatch. */
  checkpoint(scope: NativeConnectorScope, proof: NativeMobileProof): Promise<{ ok: true }>
  /** Must persist the unmodified result before ACK, idempotent for the same result only. */
  complete(scope: NativeConnectorScope, proof: NativeMobileProof, result: CallToolResult): Promise<{ ok: true }>
}
function owns(scope: NativeConnectorScope, session: NativeMobileSession) {
  return scope.workspaceId === session.workspaceId && scope.bridgeId === session.bridgeId && scope.generation === session.generation
}
/** Internal adapter: deliberately not routed until restricted durable services are implemented. */
export async function handleNativeConnectorRequest(request: Request, services: NativeConnectorServices): Promise<Response> {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers })
  let scope: NativeConnectorScope | null
  try { scope = await services.verify(request) } catch { return reply({ error: 'unavailable' }, 503) }
  if (!scope) return reply({ error: 'unauthorized' }, 401)
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } })
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) return reply({ error: 'content_type' }, 415)
  const parsed = nativeBridgeRequestSchema.safeParse(await readAuthJson(request, 16 * 1024 * 1024))
  if (!parsed.success) return reply({ error: 'invalid_request' }, 400)
  const input = parsed.data
  try {
    if (input.action === 'catalog') {
      const names = input.tools.map(tool => tool.name)
      if (new Set(names).size !== names.length || nativeCatalogDigest(input.tools) !== input.catalogDigest) return reply({ error: 'catalog_mismatch' }, 400)
      const session = nativeSessionSchema.parse(await services.registerCatalog(scope, input.tools, input.catalogDigest))
      if (!owns(scope, session) || session.catalogDigest !== input.catalogDigest) throw new Error('Session binding mismatch')
      assertNativeSession(session, session)
      return reply(session)
    }
    const session = input.action === 'poll' ? input.session : input.proof.session
    if (!owns(scope, session)) return reply({ error: 'scope_denied' }, 403)
    assertNativeSession(session, session)
    if (input.action === 'poll') {
      const raw = await services.poll(scope, session)
      if (raw === null) return reply({ claim: null })
      const claim = nativeClaimSchema.parse(raw)
      assertNativeSession(claim.session, session)
      if (!(Date.parse(claim.expiresAt) > Date.now()) || Date.parse(claim.expiresAt) > Date.parse(session.expiresAt)) throw new Error('Claim lease outside session')
      return reply({ claim })
    }
    if (!(Date.parse(input.proof.expiresAt) > Date.now()) || Date.parse(input.proof.expiresAt) > Date.parse(session.expiresAt)) return reply({ error: 'claim_expired' }, 403)
    const result = input.action === 'checkpoint' ? await services.checkpoint(scope, input.proof) : await services.complete(scope, input.proof, input.result)
    if (result.ok !== true) throw new Error('Operation not acknowledged')
    return reply({ ok: true })
  } catch { return reply({ error: 'native_operation_unavailable' }, 503) }
}
