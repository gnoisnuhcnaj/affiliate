import { nativeControlProtectedResourceMetadata } from '@/lib/agent-mcp/native-control-metadata'
import { getNativeControlBinding, nativeControlConfigured } from '@/lib/agent-mcp/native-control-policy'

/** Root protected-resource metadata fallback for MCP clients probing /.well-known/oauth-protected-resource.
 * Returns 404 (never 503) when native control is disabled or unconfigured so SDK discovery fallback
 * can continue cleanly to path-scoped discovery documents.
 */
export const dynamic = 'force-dynamic'

export async function GET() {
  const headers = { 'Cache-Control': 'no-store' }
  if (!nativeControlConfigured()) return Response.json({ error: 'not_found' }, { status: 404, headers })
  try {
    const binding = getNativeControlBinding()
    return Response.json(nativeControlProtectedResourceMetadata(binding.origin), { headers })
  } catch {
    return Response.json({ error: 'not_found' }, { status: 404, headers })
  }
}
