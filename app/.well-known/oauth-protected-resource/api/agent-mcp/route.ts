import { agentProtectedResourceMetadata } from '@/lib/agent-auth/http'
import { withInternalInventoryMetadata as withAgentMetadata } from '@/lib/agent-auth/internal-inventory-runtime'

export const dynamic = 'force-dynamic'
export async function GET() { return withAgentMetadata(agentProtectedResourceMetadata) }
