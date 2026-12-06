import { getDbOrThrow } from '@/db'
import { handleNativeControlGateway } from '@/lib/agent-mcp/native-control-gateway'
import { withNativeControlRoute } from '@/lib/agent-mcp/native-control-runtime'

/** Native control MCP endpoint. Fail closed unless explicitly configured. It is its own OAuth
 * resource (/api/agent-mcp/native) and requires a devices:control grant; a read-only credential
 * is rejected by the gateway's control-scope check, not by a shared audience URL.
 * All three methods reach the lifecycle handler, which owns method/version checks and DELETE
 * revocation; this route only gates configuration before any pool is opened.
 */
export async function POST(request: Request) {
  return withNativeControlRoute(async runtime =>
    handleNativeControlGateway(request, runtime, { appDb: await getDbOrThrow() }),
  )
}
export async function GET(request: Request) {
  return withNativeControlRoute(async runtime =>
    handleNativeControlGateway(request, runtime, { appDb: await getDbOrThrow() }),
  )
}
export async function DELETE(request: Request) {
  return withNativeControlRoute(async runtime =>
    handleNativeControlGateway(request, runtime, { appDb: await getDbOrThrow() }),
  )
}
