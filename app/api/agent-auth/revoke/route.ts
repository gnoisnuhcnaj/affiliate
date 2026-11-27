import { withInternalInventoryRoute as withAgentRoute } from '@/lib/agent-auth/internal-inventory-runtime'
import { handleAgentRevokeRequest } from '@/lib/agent-auth/http'

export async function POST(request: Request) {
  return withAgentRoute(({ db, origin }) => handleAgentRevokeRequest(request, db, origin))
}
