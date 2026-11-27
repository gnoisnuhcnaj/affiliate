import 'server-only'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { readAuthJson } from '@/lib/auth/request-security'
import { z } from 'zod'
import { MOBILE_TOOLS, isMobileToolName, type MobileToolName } from '@/connector/protocol/mobile-tools'
import { prepareWorkspaceMobileCommand } from '@/connector/protocol/workspace-mobile-command'
import type { MobileCommandResult } from '@/connector/core/mobile-command'

/** Construct only after durable OAuth access-token and fresh workspace-grant verification. */
export interface VerifiedAgentReadAccess { grantId: string; workspaceId: string; staffId: string; scopes: readonly string[] }
export interface AgentDeviceStatus { deviceId: string; name: string; online: boolean }
export interface AgentMcpDependencies {
  verify(request: Request): Promise<VerifiedAgentReadAccess | null>
  /** Must revalidate delegation and workspace authority before reading scoped records. */
  readDevices(access: VerifiedAgentReadAccess): Promise<AgentDeviceStatus[]>
  queueLaunch?: (input: unknown) => Promise<{ jobId: string; status: string }>
  /** Staging only. Discovery is not authority: enqueue must recheck the durable grant and operation policy. */
  stagingCommands?: {
    tools: readonly MobileToolName[]
    enqueue(access: VerifiedAgentReadAccess, command: ReturnType<typeof prepareWorkspaceMobileCommand>): Promise<{ jobId: string; status: string; result?: MobileCommandResult }>
  }
}
const emptyArgs = z.object({}).strict()
const launchTool = {
  name: 'mobile_launch_app',
  description: 'Queue one TikTok launch for the approved staging device. Repeat the same operation ID to read its status; no other app is supported.',
  inputSchema: { type: 'object' as const, properties: { deviceId: { type: 'string' }, operationId: { type: 'string' } }, required: ['deviceId', 'operationId'], additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}
const tool = { name: 'list_devices', description: 'Read status of devices explicitly approved for this workspace delegation. Does not read phone screens or control devices.', inputSchema: { type: 'object' as const, properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } }
/** Internal handler seam. Not wired to a public route until OAuth storage and authorization are complete. */
export async function handleAgentReadMcp(request: Request, dependencies: AgentMcpDependencies): Promise<Response> {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
  const access = await dependencies.verify(request)
  if (!access) return Response.json({ error: 'unauthorized' }, { status: 401, headers })
  const canRead = access.scopes.includes('devices:read')
  const canControl = access.scopes.includes('devices:control')
  const staging = canControl ? dependencies.stagingCommands : undefined
  const queueLaunch = canControl && !staging ? dependencies.queueLaunch : undefined
  const names = new Set(staging?.tools)
  const stagingTools = [...names].map(name => ({
    name, description: MOBILE_TOOLS[name].description,
    inputSchema: { type: 'object' as const, properties: {
      deviceId: { type: 'string' }, operationId: { type: 'string' },
      arguments: z.toJSONSchema(MOBILE_TOOLS[name].schema, { io: 'input', unrepresentable: 'any' }),
    }, required: ['deviceId', 'operationId', 'arguments'], additionalProperties: false },
  }))
  if (!canRead && !queueLaunch && !stagingTools.length) return Response.json({ error: 'insufficient_scope' }, { status: 403, headers })
  const parsedBody = await readAuthJson(request, 32 * 1024)
  if (!parsedBody) return Response.json({ error: 'invalid_request' }, { status: 400, headers })
  const server = new Server({ name: 'workspace-device-status', version: '0.1.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [...(canRead ? [tool] : []), ...(queueLaunch ? [launchTool] : []), ...stagingTools] }))
  server.setRequestHandler(CallToolRequestSchema, async message => {
    const name = message.params.name
    if (staging && isMobileToolName(name) && names.has(name)) {
      try {
        const input = message.params.arguments ?? {}
        const command = prepareWorkspaceMobileCommand({ ...input, tool: name })
        const result = await staging.enqueue(access, command)
        return {
          isError: result.result?.isError,
          content: [{ type: 'text' as const, text: JSON.stringify({ jobId: result.jobId, status: result.status }) }, ...(result.result?.content ?? [])],
        }
      } catch { return { isError: true, content: [{ type: 'text', text: 'Staging command unavailable' }] } }
    }
    if (queueLaunch && message.params.name === launchTool.name) {
      try {
        const result = await queueLaunch(message.params.arguments)
        return { content: [{ type: 'text', text: JSON.stringify({ jobId: result.jobId, status: result.status }) }] }
      } catch { return { isError: true, content: [{ type: 'text', text: 'Staging launch unavailable' }] } }
    }
    if (!canRead || message.params.name !== tool.name || !emptyArgs.safeParse(message.params.arguments ?? {}).success) return { isError: true, content: [{ type: 'text', text: 'Unknown tool or invalid arguments' }] }
    try {
      const devices = await dependencies.readDevices(access)
      // Project safe fields rather than serializing DB records or provider credentials.
      const data = z.array(z.object({ deviceId: z.string().min(1).max(100), name: z.string().max(100), online: z.boolean() }).strip()).max(32).parse(devices)
      return { content: [{ type: 'text', text: JSON.stringify({ devices: data }) }] }
    } catch { return { isError: true, content: [{ type: 'text', text: 'Workspace device access unavailable' }] } }
  })
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  try {
    await server.connect(transport)
    const response = await transport.handleRequest(request, { parsedBody })
    // JSON mode is bounded; consume before closing the per-request transport.
    const bytes = await response.arrayBuffer()
    return new Response(bytes, { status: response.status, headers: { ...Object.fromEntries(response.headers), ...headers } })
  } finally { await server.close() }
}
