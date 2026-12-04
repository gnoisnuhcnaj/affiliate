import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { NativeMobileMcp } from '@/connector/core/mobile-mcp-native'
import { handleNativeMobileMcp } from '@/lib/agent-mcp/native-server'

it('preserves native schemas and results through a real HTTP SDK client and stdio connector', async () => {
  const native = new NativeMobileMcp({ nodeExecutable: process.execPath, serverScript: path.resolve('tests/helpers/native-mobile-mcp.mjs'), cwd: process.cwd() })
  const client = new Client({ name: 'native-website-test', version: '1' })
  let active = true
  const authorize = vi.fn(async (_principal: string, call: { arguments: Readonly<Record<string, unknown>> }) => {
    if (!active || call.arguments.device && call.arguments.device !== 'ANDROID-A') throw new Error('Not authorized')
  })
  const requestFetch: typeof fetch = async (url, init) => handleNativeMobileMcp(new Request(url, init), {
    verify: async request => active && request.headers.get('authorization') === 'Bearer test-native' ? 'verified-principal' : null,
    transport: native, authorize,
  })
  try {
    await native.connect()
    await client.connect(new StreamableHTTPClientTransport(new URL('https://example.test/api/native'), { fetch: requestFetch, requestInit: { headers: { Authorization: 'Bearer test-native' } } }))
    const tools = (await client.listTools()).tools
    expect(tools).toHaveLength(6)
    const install = tools.find(tool => tool.name === 'mobile_install_app')
    expect(install?.inputSchema.required).toEqual(['device', 'path'])
    expect(install?.inputSchema.properties).not.toHaveProperty('artifactId')
    const input = { device: 'ANDROID-A', nativeOption: 'unchanged' }
    const result = await client.callTool({ name: 'mobile_native_future_tool', arguments: input })
    expect(result.structuredContent).toEqual({ native: true })
    expect(result._meta).toEqual({ original: 'preserved' })
    expect(result.content).toEqual([{ type: 'text', text: JSON.stringify({ name: 'mobile_native_future_tool', arguments: input }) }])
    expect(authorize).toHaveBeenCalledWith('verified-principal', expect.objectContaining({ tool: expect.objectContaining({ name: 'mobile_native_future_tool' }), arguments: input }))
    expect((await client.callTool({ name: 'mobile_install_app', arguments: { device: 'WRONG', path: 'approved.apk' } })).isError).toBe(true)
    active = false
    const denied = await requestFetch('https://example.test/api/native', { method: 'POST', headers: { authorization: 'Bearer test-native' }, body: '{}' })
    expect(denied.status).toBe(401)
  } finally { await client.close(); await native.close() }
})

it('rejects unauthenticated requests before reading the native catalog', async () => {
  const listTools = vi.fn()
  const response = await handleNativeMobileMcp(new Request('https://example.test/api/native', { method: 'POST', body: '{}' }), {
    verify: async () => null, authorize: async () => {}, transport: { listTools, callTool: vi.fn() },
  })
  expect(response.status).toBe(401)
  expect(listTools).not.toHaveBeenCalled()
})
