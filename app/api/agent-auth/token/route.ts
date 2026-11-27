import { withInternalInventoryRoute as withAgentRoute } from '@/lib/agent-auth/internal-inventory-runtime'
import { handleAgentTokenRequest } from '@/lib/agent-auth/http'

export async function POST(request: Request) {
  return withAgentRoute(({ db, origin }) => handleAgentTokenRequest(request, db, origin))
}
