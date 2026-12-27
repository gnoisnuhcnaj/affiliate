import 'server-only'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js'
import { readAuthJson } from '@/lib/auth/request-security'
import type { AuthorizeNativeMobileCall, NativeMobileCall, NativeMobileMcp } from '@/connector/core/mobile-mcp-native'
import { NativeOutcomeError } from './native-queued-transport'
import type { NativeToolGuard } from './native-tap-guard'

export interface NativeLocalToolHandler<Principal> {
  definitions: readonly Tool[]
  call(
    name: string,
    args: Record<string, unknown>,
    principal: Principal,
    signal: AbortSignal,
  ): Promise<CallToolResult | null>
}

export interface NativeMobileMcpDependencies<Principal> {
  /** Resolve a fresh authenticated principal; never use a request-supplied workspace. */
  verify(request: Request): Promise<Principal | null>
  /** A connector-bound transport, not a process spawned using caller-provided paths. */
  transport: Pick<NativeMobileMcp, 'listTools' | 'callTool'>
  /** Enforce host/device/path authority and consequential-action consent before native dispatch. */
  authorize(principal: Principal, call: NativeMobileCall): Promise<void>
  /** Optional durable queue transport scoped to the SDK request ID, never native tool arguments. */
  invocationTransport?(principal: Principal, invocation: { requestId: string | number; signal: AbortSignal }): Pick<NativeMobileMcp, 'callTool'>
  /** Optional server-side companion tools (e.g. live selector calibration) executed directly after auth. */
  localTools?: NativeLocalToolHandler<Principal>
  /** Optional last check that may refuse a call before it reaches the phone. */
  guard?: NativeToolGuard
}

/** Internal native-contract adapter only. No public route or customer release gate is opened.
 * The connector transport and authorization must be bound to the verified principal by the host.
 */
export async function handleNativeMobileMcp<Principal>(request: Request, dependencies: NativeMobileMcpDependencies<Principal>): Promise<Response> {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
  const principal = await dependencies.verify(request)
  if (principal === null) return Response.json({ error: 'unauthorized' }, { status: 401, headers })
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } })
  const body = await readAuthJson(request, 1024 * 1024)
  if (!body) return Response.json({ error: 'invalid_request' }, { status: 400, headers })
  const authorize: AuthorizeNativeMobileCall = call => dependencies.authorize(principal, call)
  const server = new Server({ name: 'workspace-native-mobile-transport', version: '0.1.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const upstream = await dependencies.transport.listTools(async () => {})
    if (!dependencies.localTools) return { tools: upstream }
    const upstreamNames = new Set(upstream.map(tool => tool.name))
    const extras = dependencies.localTools.definitions.filter(tool => !upstreamNames.has(tool.name))
    return { tools: [...upstream, ...extras] }
  })
  server.setRequestHandler(CallToolRequestSchema, async (message, extra) => {
    try {
      const localDef = dependencies.localTools?.definitions.find(tool => tool.name === message.params.name)
      if (localDef && dependencies.localTools) {
        const handled = await dependencies.localTools.call(
          message.params.name,
          message.params.arguments ?? {},
          principal,
          extra.signal,
        )
        if (handled) return handled
      }
      // Native device/path/batch arguments go to the policy unchanged. No app-only wrapper fields.
      const transportFor = (requestId: string | number) =>
        dependencies.invocationTransport?.(principal, { requestId, signal: extra.signal }) ?? dependencies.transport
      const args = message.params.arguments ?? {}
      const refusal = await dependencies.guard?.(message.params.name, args, () =>
        // Its own operation identity: this read must never be mistaken for the agent's call.
        transportFor(`${extra.requestId}:screen`).callTool(
          'mobile_list_elements_on_screen', { device: args.device, format: 'json' }, authorize, extra.signal,
        ),
      )
      if (refusal) return { isError: true, content: [{ type: 'text' as const, text: refusal }] }
      return await transportFor(extra.requestId).callTool(message.params.name, args, authorize, extra.signal)
    } catch (error) {
      if (error instanceof NativeOutcomeError) return { isError: true, content: [{ type: 'text' as const, text: error.message }] }
      // Do not echo native paths, secrets or ambiguous transport errors. Never retry a tool call here.
      return { isError: true, content: [{ type: 'text' as const, text: 'Native mobile command unavailable; inspect execution status before retrying' }] }
    }
  })
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  try {
    await server.connect(transport)
    const response = await transport.handleRequest(request, { parsedBody: body })
    const bytes = await response.arrayBuffer()
    return new Response(bytes, { status: response.status, headers: { ...Object.fromEntries(response.headers), ...headers } })
  } finally { await server.close() }
}
