import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

export const AGENT_READ_SCOPE = 'devices:read'
export const AGENT_CONTROL_SCOPE = 'devices:control'
export const AGENT_CONTROL_TTL_MS = 5 * 60_000
export const agentScopeSchema = z.enum([AGENT_READ_SCOPE, AGENT_CONTROL_SCOPE])
export const AGENT_CODE_TTL_MS = 5 * 60_000
export const AGENT_ACCESS_TTL_MS = 15 * 60_000
export const AGENT_FAMILY_TTL_MS = 30 * 24 * 60 * 60_000

/** Only trusted server configuration may determine the OAuth issuer/resource. */
export function agentResource(configuredOrigin: string): string {
  const url = new URL(configuredOrigin)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Canonical HTTPS agent origin required')
  return `${url.origin}/api/agent-mcp`
}
function redirectUrl(value: string) {
  const url = new URL(value)
  if (value.length > 2048 || url.username || url.password || url.hash || !['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid registered redirect URI')
  if (['code', 'state', 'error', 'error_description'].some(key => url.searchParams.has(key))) throw new Error('Reserved OAuth callback parameter')
  if (url.protocol === 'http:' && !['127.0.0.1', '[::1]'].includes(url.hostname) && !(url.hostname === 'localhost' && url.port)) throw new Error('HTTP redirect requires numeric loopback or an explicit localhost port')
  return url
}
/** Loopback exceptions vary only the port, never the host/path/query. */
export function validateAgentRedirect(requested: string, registered: readonly string[]): string {
  const target = redirectUrl(requested)
  const valid = registered.some(value => {
    const allowed = redirectUrl(value)
    if (target.protocol === 'http:' && allowed.protocol === 'http:' && target.hostname !== 'localhost') return target.hostname === allowed.hostname && target.pathname === allowed.pathname && target.search === allowed.search
    return requested === value
  })
  if (!valid) throw new Error('Redirect URI is not registered')
  return requested
}
const authorizationSchema = z.object({
  response_type: z.literal('code'), client_id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  redirect_uri: z.string().min(1).max(2048), resource: z.string().max(2048),
  scope: agentScopeSchema, state: z.string().min(1).max(1024),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/), code_challenge_method: z.literal('S256'),
}).strict()
export type AgentAuthorization = z.infer<typeof authorizationSchema>
export function parseAgentAuthorization(input: unknown, configuredOrigin: string, allowedScope: AgentAuthorization['scope'] = AGENT_READ_SCOPE): AgentAuthorization {
  const value = authorizationSchema.parse(input)
  if (value.scope !== allowedScope) throw new Error('OAuth scope unavailable')
  if (value.resource !== agentResource(configuredOrigin)) throw new Error('Invalid OAuth resource')
  redirectUrl(value.redirect_uri)
  return value
}
export function verifyAgentPkce(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return false
  const expected = createHash('sha256').update(verifier).digest('base64url')
  return timingSafeEqual(Buffer.from(expected), Buffer.from(challenge))
}
