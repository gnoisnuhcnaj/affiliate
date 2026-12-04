import 'server-only'
import { agentControlResource } from '@/lib/agent-auth/contract'
import { getNativeControlBinding, nativeControlConfigured } from './native-control-policy'

/** Native control is its own OAuth resource (audience), so a control token is never accepted by
 * the read-only inventory endpoint and vice versa. Read metadata stays byte-identical.
 */
export function nativeControlProtectedResourceMetadata(origin: string) {
  return {
    resource: agentControlResource(origin),
    authorization_servers: [agentControlResource(origin)],
    scopes_supported: ['devices:control'],
    bearer_methods_supported: ['header'],
  }
}

/** Path-scoped authorization server document for the native resource. Advertises all served
 * native OAuth endpoints including RFC 7591 dynamic client registration for public PKCE clients.
 */
export function nativeControlAuthorizationServerMetadata(origin: string) {
  const issuer = agentControlResource(origin)
  return {
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    revocation_endpoint: `${issuer}/revoke`,
    registration_endpoint: `${issuer}/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['devices:control'],
    resource: agentControlResource(origin),
  }
}

/** Only an explicit, fully configured native deployment serves these documents. */
export function withNativeControlMetadata(build: (origin: string) => object): Response {
  if (!nativeControlConfigured()) return Response.json({ error: 'temporarily_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  try {
    const binding = getNativeControlBinding()
    return Response.json(build(binding.origin), { headers: { 'Cache-Control': 'no-store' } })
  } catch { return Response.json({ error: 'temporarily_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } }) }
}
