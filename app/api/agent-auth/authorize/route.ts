import { withInternalInventoryRoute as withAgentRoute } from '@/lib/agent-auth/internal-inventory-runtime'
import { agentReleaseGate } from '@/lib/agent-auth/http'
import { handleAgentAuthorizationStart } from '@/lib/agent-auth/pending'

export async function GET(request: Request) {
  return withAgentRoute(({ db, origin }) => handleAgentAuthorizationStart(request, db, origin))
}

export async function POST() {
  return agentReleaseGate() ?? new Response(null, { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store' } })
}
