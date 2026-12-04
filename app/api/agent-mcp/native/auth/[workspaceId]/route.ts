import { getDbOrThrow } from '@/db'
import { withNativeControlRoute } from '@/lib/agent-mcp/native-control-runtime'
import { handleNativeControlBrowserRequest } from '@/lib/agent-mcp/native-control-browser'

/** Native control consent endpoint. Accepts the configured workspace ID or `'current'` alias;
 * the staff cookie and permission are re-verified inside the handler. */
async function handle(request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  return withNativeControlRoute(async runtime => {
    const { workspaceId } = await params
    return handleNativeControlBrowserRequest(request, runtime, await getDbOrThrow(), workspaceId)
  })
}
export const GET = handle
export const POST = handle
