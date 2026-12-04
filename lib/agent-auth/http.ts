import 'server-only'
import type { DbConnection } from '@/db'
import { assertCustomerWorkspaceAccess } from '@/lib/workspaces/context'
import { AGENT_READ_SCOPE, agentAllowedResources, agentResource, agentScopeAllowed, agentScopeSchema, type AgentScopeAllowance } from './contract'
import { exchangeAgentCredential, revokeAgentCredential } from './runtime'
const headers = { 'Cache-Control': 'no-store', Pragma: 'no-cache', 'X-Content-Type-Options': 'nosniff' }
export function agentServiceUnavailable() { return Response.json({ error: 'temporarily_unavailable' }, { status: 503, headers }) }
/** No live route may acquire a database before this release gate. */
export function agentReleaseGate(): Response | null {
  try { assertCustomerWorkspaceAccess(); return null } catch { return agentServiceUnavailable() }
}
export function agentProtectedResourceMetadata(origin: string) {
  const resource = agentResource(origin)
  return { resource, authorization_servers: [new URL(resource).origin], scopes_supported: ['devices:read'], bearer_methods_supported: ['header'] }
}
export function agentOAuthMetadata(origin: string) {
  const resource = agentResource(origin), issuer = new URL(resource).origin
  return { issuer, authorization_endpoint: `${issuer}/api/agent-auth/authorize`, token_endpoint: `${issuer}/api/agent-auth/token`, revocation_endpoint: `${issuer}/api/agent-auth/revoke`, response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['devices:read'] }
}
/** Bounded form decoder rejects duplicate fields instead of silently selecting one. */
export async function readAgentOAuthForm(request: Request): Promise<Record<string, string>> {
  if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('content-type') ?? '') || !request.body) throw new Error('Invalid form')
  const reader = request.body.getReader(), chunks: Uint8Array[] = []
  let total = 0, expired = false
  const timeout = setTimeout(() => { expired = true; void reader.cancel().catch(() => {}) }, 5000)
  try {
    while (true) { const part = await reader.read(); if (part.done) break; total += part.value.byteLength; if (total > 8192) throw new Error('Form too large'); chunks.push(part.value) }
    if (expired) throw new Error('OAuth form timeout')
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
    const values = new Map<string, string>()
    for (const [key, value] of form) {
      if (values.has(key)) throw new Error('Duplicate OAuth parameter')
      values.set(key, value)
    }
    return Object.fromEntries(values)
  } finally { clearTimeout(timeout); await reader.cancel().catch(() => {}); reader.releaseLock() }
}
/** Internal testable handler: public wrapper must apply release gate and trusted runtime pool first. */
export async function handleAgentTokenRequest(request: Request, db: DbConnection, origin: string, scope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  try {
    const input = await readAgentOAuthForm(request)
    if (input.grant_type !== 'authorization_code' && input.grant_type !== 'refresh_token') throw new Error('Unsupported grant')
    const allowed = input.grant_type === 'authorization_code'
      ? ['grant_type', 'client_id', 'client_secret', 'code', 'code_verifier', 'redirect_uri', 'resource']
      : ['grant_type', 'client_id', 'client_secret', 'refresh_token', 'resource', 'scope']
    if (Object.keys(input).some(key => !allowed.includes(key)) || !input.client_id) throw new Error('Invalid request')
    if ('client_secret' in input && input.client_secret !== '') throw new Error('Client secret unsupported')
    let effectiveScope: AgentScopeAllowance = scope
    if (input.grant_type === 'refresh_token' && input.scope !== undefined && input.scope.trim() !== '') {
      const requestedScopes = input.scope.trim().split(/\s+/).filter(token => token.length > 0 && token !== 'offline_access')
      if (requestedScopes.length > 1 || requestedScopes.some(token => !agentScopeAllowed(scope, token))) throw new Error('Invalid refresh scope')
      if (requestedScopes.length === 1) effectiveScope = agentScopeSchema.parse(requestedScopes[0])
    }
    const allowedResources = agentAllowedResources(origin, effectiveScope)
    const resource = input.resource?.trim() || (allowedResources.length === 1 ? allowedResources[0] : '')
    if (!resource) throw new Error('Invalid request')
    const result = input.grant_type === 'authorization_code'
      ? await exchangeAgentCredential(db, origin, { kind: 'code', token: input.code ?? '', clientId: input.client_id, redirectUri: input.redirect_uri ?? '', resource, verifier: input.code_verifier ?? '' }, Date.now(), effectiveScope)
      : await exchangeAgentCredential(db, origin, { kind: 'refresh', token: input.refresh_token ?? '', clientId: input.client_id, resource }, Date.now(), effectiveScope)
    return Response.json({ access_token: result.accessToken, refresh_token: result.refreshToken, token_type: result.tokenType, scope: result.scope, expires_in: Math.max(0, Math.floor((Date.parse(result.expiresAt) - Date.now()) / 1000)) }, { headers })
  } catch { return Response.json({ error: 'invalid_grant' }, { status: 400, headers }) }
}
export async function handleAgentRevokeRequest(request: Request, db: DbConnection, origin: string) {
  try {
    const input = await readAgentOAuthForm(request)
    if (!input.client_id || !input.token || Object.keys(input).some(key => !['client_id', 'token', 'token_type_hint'].includes(key))) throw new Error('Invalid request')
    await revokeAgentCredential(db, origin, input.token, input.client_id)
    return new Response(null, { status: 200, headers })
  } catch { return Response.json({ error: 'invalid_request' }, { status: 400, headers }) }
}
