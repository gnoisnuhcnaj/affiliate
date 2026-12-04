import { handleAgentRevokeRequest } from '@/lib/agent-auth/http'
import { withNativeControlRoute } from '@/lib/agent-mcp/native-control-runtime'

/** Native control revocation. Revocation is scope-agnostic in the engine: the stored grant is
 * looked up from the token itself, so only a control-scoped runtime pool is opened here.
 */
export async function POST(request: Request) {
  return withNativeControlRoute(runtime => handleAgentRevokeRequest(request, runtime.user, runtime.binding.origin))
}
