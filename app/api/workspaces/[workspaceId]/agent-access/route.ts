import { cookies } from 'next/headers'
import { getDbOrThrow } from '@/db'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { AGENT_PENDING_COOKIE } from '@/lib/agent-auth/pending'
import { handleAgentBrowserRequest } from '@/lib/agent-auth/browser'
import { withInternalInventoryRoute as withAgentRoute } from '@/lib/agent-auth/internal-inventory-runtime'
import { assertInternalInventoryWorkspace } from '@/lib/agent-auth/internal-inventory-policy'

async function handle(request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  return withAgentRoute(async ({ db, origin, binding }) => {
    const { workspaceId } = await params
    assertInternalInventoryWorkspace(binding, workspaceId)
    const jar = await cookies()
    return handleAgentBrowserRequest(request, db, await getDbOrThrow(), jar.get(SESSION_COOKIE)?.value, workspaceId, origin, jar.get(AGENT_PENDING_COOKIE)?.value)
  })
}
export const GET = handle
export const POST = handle
