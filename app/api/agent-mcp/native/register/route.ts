import { handleNativeControlDcr } from '@/lib/agent-mcp/native-control-dcr'
import { withNativeControlRoute } from '@/lib/agent-mcp/native-control-runtime'

/** RFC 7591 dynamic client registration for native Mobile MCP control (public PKCE clients only). */
export async function POST(request: Request) {
  return withNativeControlRoute(runtime => handleNativeControlDcr(request, runtime.user, runtime.binding.workspaceId))
}

export async function GET() {
  return new Response(null, { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
}
