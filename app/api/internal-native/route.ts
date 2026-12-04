import { handleAuthorizedNativeConnector } from '@/lib/agent-mcp/native-machine-authority'
import { withNativeControlRoute } from '@/lib/agent-mcp/native-control-runtime'

/** Outbound connector protocol only; never a dashboard cookie or legacy API-key fallback. */
export async function POST(request: Request) {
  return withNativeControlRoute(runtime => handleAuthorizedNativeConnector(request, {
    machineDb: runtime.machine,
    authorityDb: runtime.authority,
    origin: runtime.binding.origin,
    binding: runtime.binding,
  }))
}
