import { handleAgentAuthorizationStart } from '@/lib/agent-auth/pending'
import { AGENT_CONTROL_SCOPE } from '@/lib/agent-auth/contract'
import { withNativeControlRoute } from '@/lib/agent-mcp/native-control-runtime'

/** Registered-client OAuth start for native control. It allows only the control scope, so the
 * read-only authorize endpoint keeps its exact behaviour and cannot mint a control grant.
 */
export async function GET(request: Request) {
  return withNativeControlRoute(runtime => handleAgentAuthorizationStart(request, runtime.user, runtime.binding.origin, AGENT_CONTROL_SCOPE))
}
export async function POST() {
  return Response.json({ error: 'method_not_allowed' }, { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store' } })
}
