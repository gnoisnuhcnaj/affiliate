import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { DbConnection } from '@/db'
import { dispatchTool, MCP_TOOLS } from './mcp-tools'

/**
 * Stateless Streamable-HTTP MCP endpoint wiring (POST /api/mcp).
 *
 * - JSON-response mode only (`enableJsonResponse`): every exchange is one
 *   plain request/response — no SSE streams through the openship reverse
 *   proxy, which has no streaming precedent.
 * - Server AND transport are constructed PER REQUEST: the stateless transport
 *   actively throws if reused across requests, and a module-scoped Server
 *   would leak per-request handler `extra` state.
 * - The body is parsed ONCE here and handed to the transport as
 *   `parsedBody` — App Router request bodies are single-consumption streams.
 * - Auth is NOT handled here: the route runs verifyAgentAuth first.
 */

const SERVER_INFO = { name: 'affiliate-livougroup', version: '1.0.0' }

const SERVER_INSTRUCTIONS =
  'Tools operasional Affiliate LivouGroup untuk siklus posting Threads: ambil task, kerjakan ' +
  '(claim), lapor hasil posting/kegagalan, setor hasil hunting. Dua tool baca tersedia untuk ' +
  'konten gallery dan ringkasan tracker. Tulis HANYA mencakup siklus posting-tracker — master data ' +
  '(produk/foto/album/akun) tidak bisa diubah lewat sini. Alur wajib: heartbeat → fetchTasks → ' +
  'claimTask → posting → reportPosting (atau attachFailureScreenshot + failTask).'

export async function handleMcpPost(request: Request, db: DbConnection): Promise<Response> {
  const parsedBody = await request.json().catch(() => null)

  const server = new Server(SERVER_INFO, {
    capabilities: { tools: {} },
    instructions: SERVER_INSTRUCTIONS,
  })
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: MCP_TOOLS }))
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params
    const result = await dispatchTool(db, name, (args ?? {}) as Record<string, unknown>)
    return {
      content: [{ type: 'text', text: result.text }],
      ...(result.isError ? { isError: true } : {}),
    }
  })

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless mode: no session ids to track
    enableJsonResponse: true,
  })
  await server.connect(transport)
  return transport.handleRequest(request, { parsedBody })
}
