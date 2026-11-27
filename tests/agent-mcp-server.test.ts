import { expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { handleAgentReadMcp } from '@/lib/agent-mcp/server'
import { compileMobileAcceptancePolicy } from '@/lib/workspaces/mobile-acceptance-policy'

it('runs a real SDK client against the scoped read-only transport without legacy tools', async () => {
  const readDevices = vi.fn(async () => [{ deviceId: 'approved-device', name: 'Synthetic', online: true, serial: 'PRIVATE-SERIAL' }])
  const requestFetch: typeof fetch = async (url, init) => handleAgentReadMcp(new Request(url, init), { verify: async request => request.headers.get('authorization') === 'Bearer synthetic' ? { grantId: 'grant-a', workspaceId: 'workspace-a', staffId: 'staff-a', scopes: ['devices:read'] } : null, readDevices })
  const client = new Client({ name: 'synthetic-sdk-client', version: '1' })
  const transport = new StreamableHTTPClientTransport(new URL('https://example.test/api/agent-mcp'), { fetch: requestFetch, requestInit: { headers: { Authorization: 'Bearer synthetic' } } })
  try {
    await client.connect(transport)
    expect((await client.listTools()).tools.map(tool => tool.name)).toEqual(['list_devices'])
    const result = await client.callTool({ name: 'list_devices', arguments: {} })
    expect(JSON.stringify(result)).toContain('approved-device')
    expect(JSON.stringify(result)).not.toContain('PRIVATE-SERIAL')
    expect(readDevices).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 'workspace-a' }))
    const denied = await client.callTool({ name: 'list_devices', arguments: { workspaceId: 'workspace-b' } })
    expect(denied.isError).toBe(true)
    expect(readDevices).toHaveBeenCalledTimes(1)
    expect((await client.callTool({ name: 'mobile_launch_app', arguments: {} })).isError).toBe(true)
  } finally { await client.close() }
})
it('dispatches multiple approved tool names through one staging MCP adapter without enabling them for a read grant', async () => {
  const context = { workspaceId: 'workspace-a', delegationId: 'grant-a', deviceId: 'device-a', bridgeGeneration: 1 }
  const first = { deviceId: 'device-a', operationId: 'op-1', arguments: {} }
  const second = { deviceId: 'device-a', operationId: 'op-2', arguments: { direction: 'up' } }
  const policy = compileMobileAcceptancePolicy({ ...context, expiresAt: 2000 }, [
    { ...first, tool: 'mobile_get_foreground_app' }, { ...second, tool: 'mobile_swipe_on_screen' },
  ], 1000)
  const enqueue = vi.fn(async (access, command) => {
    const approved = policy.authorize({ deviceId: command.deviceId, operationId: command.operationId, tool: command.tool, arguments: command.arguments }, {
      ...context, workspaceId: access.workspaceId, delegationId: access.grantId,
    }, 1500)
    return { jobId: approved.operationId, status: 'queued' }
  })
  for (const scope of ['devices:control', 'devices:read']) {
    const client = new Client({ name: 'fixture-catalog', version: '1' })
    const requestFetch: typeof fetch = async (url, init) => handleAgentReadMcp(new Request(url, init), {
      verify: async () => ({ grantId: context.delegationId, workspaceId: context.workspaceId, staffId: 'staff-a', scopes: [scope] }),
      readDevices: async () => [], stagingCommands: { tools: policy.tools, enqueue },
    })
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL('https://example.test/api/agent-mcp'), { fetch: requestFetch }))
      const names = (await client.listTools()).tools.map(tool => tool.name)
      if (scope === 'devices:read') {
        expect(names).toEqual(['list_devices'])
        expect((await client.callTool({ name: 'mobile_swipe_on_screen', arguments: second })).isError).toBe(true)
        continue
      }
      expect(names).toEqual(policy.tools)
      for (const [name, args] of [['mobile_get_foreground_app', first], ['mobile_swipe_on_screen', second]] as const) {
        const result = await client.callTool({ name, arguments: args })
        expect(result.content).toEqual([{ type: 'text', text: JSON.stringify({ jobId: args.operationId, status: 'queued' }) }])
      }
      expect((await client.callTool({ name: 'mobile_swipe_on_screen', arguments: { ...second, arguments: { direction: 'down' } } })).isError).toBe(true)
      expect((await client.callTool({ name: 'mobile_swipe_on_screen', arguments: { ...second, arguments: { direction: 'up', device: 'other' } } })).isError).toBe(true)
    } finally { await client.close() }
  }
  expect(enqueue).toHaveBeenCalledTimes(3)
})

it('rejects missing delegation and insufficient scope before invoking the reader', async () => {
  const readDevices = vi.fn(async () => [])
  const request = () => new Request('https://example.test/api/agent-mcp', { method: 'POST', body: '{}' })
  expect((await handleAgentReadMcp(request(), { verify: async () => null, readDevices })).status).toBe(401)
  expect((await handleAgentReadMcp(request(), { verify: async () => ({ grantId: 'a', workspaceId: 'a', staffId: 'a', scopes: [] }), readDevices })).status).toBe(403)
  expect(readDevices).not.toHaveBeenCalled()
})
