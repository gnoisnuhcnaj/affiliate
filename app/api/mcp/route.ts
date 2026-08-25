import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { handleMcpPost } from '@/lib/mcp-server'

export const dynamic = 'force-dynamic'

/**
 * Remote MCP endpoint for the Hermes agent — same AGENT_API_KEY bearer auth
 * as the REST API under /api/agent/, stateless JSON-RPC over Streamable HTTP
 * (POST only; no GET/SSE export by design, see lib/mcp-server.ts).
 */
export async function POST(request: Request) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const db = await getDbOrThrow()
  return handleMcpPost(request, db)
}
