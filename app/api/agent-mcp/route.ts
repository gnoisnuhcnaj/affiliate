import { withInternalInventoryRoute as withAgentRoute } from '@/lib/agent-auth/internal-inventory-runtime'
import { agentReleaseGate } from '@/lib/agent-auth/http'
import { handleScopedAgentMcp } from '@/lib/agent-mcp/runtime'

export async function POST(request: Request) {
  return withAgentRoute(({ db, origin }) => handleScopedAgentMcp(request, db, origin))
}
function unsupported() {
  return agentReleaseGate() ?? new Response(null, { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } })
}
export const GET = unsupported
export const DELETE = unsupported
