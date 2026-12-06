import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import {
  AGENT_DEFAULT_TTL_MS,
  AGENT_MAX_BOUNDED_TTL_MS,
  AGENT_NEVER_EXPIRES_AT,
  AGENT_SESSION_DURATIONS,
  DEFAULT_AGENT_SESSION_DURATION,
  isAgentSessionDurationValue,
  isNeverExpiringAgentTimestamp,
  isValidAgentDelegationExpiry,
  resolveAgentDurationExpiresAt,
  type AgentSessionDurationValue,
} from './durations'

export {
  AGENT_DEFAULT_TTL_MS,
  AGENT_MAX_BOUNDED_TTL_MS,
  AGENT_NEVER_EXPIRES_AT,
  AGENT_SESSION_DURATIONS,
  DEFAULT_AGENT_SESSION_DURATION,
  isAgentSessionDurationValue,
  isNeverExpiringAgentTimestamp,
  isValidAgentDelegationExpiry,
  resolveAgentDurationExpiresAt,
  type AgentSessionDurationValue,
}

export const AGENT_READ_SCOPE = 'devices:read'
export const AGENT_CONTROL_SCOPE = 'devices:control'
export const AGENT_CONTROL_TTL_MS = AGENT_MAX_BOUNDED_TTL_MS
export const AGENT_CONTROL_DEFAULT_TTL_MS = AGENT_DEFAULT_TTL_MS
export const agentScopeSchema = z.enum([AGENT_READ_SCOPE, AGENT_CONTROL_SCOPE])
export const AGENT_CODE_TTL_MS = 5 * 60_000
export const AGENT_ACCESS_TTL_MS = 15 * 60_000
export const AGENT_FAMILY_TTL_MS = AGENT_MAX_BOUNDED_TTL_MS

/** A caller may permit exactly one scope (unchanged default) or an explicit reviewed set.
 * Arrays never widen a stored grant: the stored delegation scope must be a member.
 */
export type AgentScopeAllowance = AgentAuthorization['scope'] | readonly AgentAuthorization['scope'][]
export function agentScopeAllowed(allowed: AgentScopeAllowance, scope: string): boolean {
  return Array.isArray(allowed) ? (allowed as readonly string[]).includes(scope) : allowed === scope
}

/** Only trusted server configuration may determine the OAuth issuer/resource. */
export function agentResource(configuredOrigin: string): string {
  const url = new URL(configuredOrigin)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Canonical HTTPS agent origin required')
  return `${url.origin}/api/agent-mcp`
}
/** Native control is a distinct endpoint of the same server, so it has its own OAuth resource
 * (audience) and a path-scoped issuer. Read grants keep the canonical /api/agent-mcp resource;
 * a scope never widens or redirects the audience.
 */
export function agentControlResource(configuredOrigin: string): string {
  return `${agentResource(configuredOrigin)}/native`
}
export function agentResourceForScope(configuredOrigin: string, scope: string): string {
  return scope === AGENT_CONTROL_SCOPE ? agentControlResource(configuredOrigin) : agentResource(configuredOrigin)
}
/** Resource values a token request may present for the allowed scopes. The stored grant resource
 * is still re-checked against its own scope by the delegation reader.
 */
export function agentAllowedResources(configuredOrigin: string, allowance: AgentScopeAllowance): string[] {
  const scopes = Array.isArray(allowance) ? allowance : [allowance]
  return [...new Set(scopes.map(scope => agentResourceForScope(configuredOrigin, scope)))]
}
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost'])

export function redirectUrl(value: string) {
  const url = new URL(value)
  if (value.length > 2048 || url.username || url.password || url.hash || !['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid registered redirect URI')
  if (['code', 'state', 'error', 'error_description'].some(key => url.searchParams.has(key))) throw new Error('Reserved OAuth callback parameter')
  if (url.protocol === 'http:' && !LOOPBACK_HOSTS.has(url.hostname)) throw new Error('HTTP redirect requires loopback host (127.0.0.1, [::1], or localhost)')
  return url
}
/** Loopback exceptions (RFC 8252 §7.3) vary only the port, never the host/path/query. */
export function validateAgentRedirect(requested: string, registered: readonly string[]): string {
  const target = redirectUrl(requested)
  const valid = registered.some(value => {
    const allowed = redirectUrl(value)
    if (target.protocol === 'http:' && allowed.protocol === 'http:' && LOOPBACK_HOSTS.has(target.hostname)) {
      return target.hostname === allowed.hostname && target.pathname === allowed.pathname && target.search === allowed.search
    }
    return requested === value
  })
  if (!valid) throw new Error('Redirect URI is not registered')
  return requested
}
const rawAuthorizationSchema = z.object({
  response_type: z.literal('code'), client_id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  redirect_uri: z.string().min(1).max(2048), resource: z.string().max(2048).optional(),
  scope: z.string().max(512).optional(), state: z.string().min(1).max(1024),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/), code_challenge_method: z.literal('S256'),
}).strict()
const authorizationSchema = z.object({
  response_type: z.literal('code'), client_id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  redirect_uri: z.string().min(1).max(2048), resource: z.string().max(2048),
  scope: agentScopeSchema, state: z.string().min(1).max(1024),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/), code_challenge_method: z.literal('S256'),
}).strict()
export type AgentAuthorization = z.infer<typeof authorizationSchema>
export function parseAgentAuthorization(input: unknown, configuredOrigin: string, allowedScope: AgentScopeAllowance = AGENT_READ_SCOPE): AgentAuthorization {
  const raw = rawAuthorizationSchema.parse(input)
  const rawScope = raw.scope?.trim() ?? ''
  let resolvedScope: AgentAuthorization['scope']
  if (!rawScope) {
    if (typeof allowedScope !== 'string') throw new Error('OAuth scope unavailable')
    resolvedScope = allowedScope
  } else {
    const remaining = rawScope.split(/\s+/).filter(token => token.length > 0 && token !== 'offline_access')
    if (remaining.length !== 1) throw new Error('OAuth scope unavailable')
    resolvedScope = agentScopeSchema.parse(remaining[0])
    if (!agentScopeAllowed(allowedScope, resolvedScope)) throw new Error('OAuth scope unavailable')
  }
  // Exact audience for the allowed scope only; a scope never widens or redirects it.
  const canonicalResource = agentResourceForScope(configuredOrigin, resolvedScope)
  const rawResource = raw.resource?.trim() ?? ''
  const resolvedResource = rawResource || (agentAllowedResources(configuredOrigin, resolvedScope).length === 1 ? canonicalResource : '')
  if (resolvedResource !== canonicalResource) throw new Error('Invalid OAuth resource')
  redirectUrl(raw.redirect_uri)
  return authorizationSchema.parse({ ...raw, scope: resolvedScope, resource: resolvedResource })
}
export function verifyAgentPkce(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return false
  const expected = createHash('sha256').update(verifier).digest('base64url')
  return timingSafeEqual(Buffer.from(expected), Buffer.from(challenge))
}
