import 'server-only'
import { AGENT_READ_SCOPE, parseAgentAuthorization, type AgentAuthorization } from './contract'

const authorizationFields = new Set<string>([
  'response_type', 'client_id', 'redirect_uri', 'resource', 'scope', 'state', 'code_challenge', 'code_challenge_method',
] satisfies Array<keyof AgentAuthorization>)
/** Decode only; caller persists validated fields server-side before navigating to consent.
 * Never construct login return URLs from the client's redirect_uri or carry authorization codes/tokens here.
 */
export function parseAgentAuthorizationRequest(request: Request, origin: string, scope: AgentAuthorization['scope'] = AGENT_READ_SCOPE) {
  const incoming = new URL(request.url)
  if (incoming.search.length > 12_288) throw new Error('Authorization query too large')
  const values = new Map<string, string>()
  for (const [key, value] of incoming.searchParams) {
    if (!authorizationFields.has(key)) throw new Error('Unknown authorization parameter')
    if (values.has(key)) throw new Error('Duplicate authorization parameter')
    values.set(key, value)
  }
  return parseAgentAuthorization(Object.fromEntries(values), origin, scope)
}
