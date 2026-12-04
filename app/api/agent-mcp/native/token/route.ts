import { handleAgentTokenRequest } from '@/lib/agent-auth/http'
import { AGENT_CONTROL_SCOPE } from '@/lib/agent-auth/contract'
import { withNativeControlRoute } from '@/lib/agent-mcp/native-control-runtime'

/** Native control token endpoint (code + refresh). Only the control scope is issued; the
 * canonical resource check and the stored-grant scope check still apply inside the handler.
 */
export async function POST(request: Request) {
  return withNativeControlRoute(runtime => handleAgentTokenRequest(request, runtime.user, runtime.binding.origin, AGENT_CONTROL_SCOPE))
}
