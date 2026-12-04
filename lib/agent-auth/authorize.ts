import 'server-only'
import { AGENT_READ_SCOPE, parseAgentAuthorization, type AgentAuthorization, type AgentScopeAllowance } from './contract'

const authorizationFields = new Set<string>([
  'response_type', 'client_id', 'redirect_uri', 'resource', 'scope', 'state', 'code_challenge', 'code_challenge_method',
] satisfies Array<keyof AgentAuthorization>)
const ignoredAuthorizationFields = new Set<string>(['prompt', 'login_hint', 'max_age'])
/** Decode only; caller persists validated fields server-side before navigating to consent.
 * Never construct login return URLs from the client's redirect_uri or carry authorization codes/tokens here.
 */
export function parseAgentAuthorizationRequest(request: Request, origin: string, scope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  const incoming = new URL(request.url)
  if (incoming.search.length > 12_288) throw new Error('Authorization query too large')
  const values = new Map<string, string>()
  const seen = new Set<string>()
  for (const [key, value] of incoming.searchParams) {
    if (!authorizationFields.has(key) && !ignoredAuthorizationFields.has(key)) throw new Error('Unknown authorization parameter')
    if (seen.has(key)) throw new Error('Duplicate authorization parameter')
    seen.add(key)
    if (authorizationFields.has(key)) values.set(key, value)
  }
  return parseAgentAuthorization(Object.fromEntries(values), origin, scope)
}
