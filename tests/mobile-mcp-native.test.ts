import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { NativeMobileMcp } from '@/connector/core/mobile-mcp-native'

async function withNative(run: (client: NativeMobileMcp) => Promise<void>) {
  const client = new NativeMobileMcp({ nodeExecutable: process.execPath, serverScript: path.resolve('tests/helpers/native-mobile-mcp.mjs'), cwd: process.cwd() })
  try { await client.connect(); await run(client) } finally { await client.close() }
}

describe('native upstream Mobile MCP transport', () => {
  it('discovers every page and preserves upstream tool definitions, including tools absent from the app registry', async () => {
    await withNative(async client => {
      const authorize = vi.fn(async () => {})
      const tools = await client.listTools(authorize)
      expect(tools).toHaveLength(6)
      expect(tools.find(tool => tool.name === 'mobile_native_future_tool')).toMatchObject({
        description: 'Not in the app registry', annotations: { readOnlyHint: true },
        inputSchema: { required: ['device', 'nativeOption'] },
      })
      expect(authorize).toHaveBeenCalledOnce()
      tools[0].description = 'caller mutation'
      expect((await client.listTools(authorize))[0].description).toBe('Native device inventory')
    })
  })

  it('forwards native arguments and content without replacing filenames with app-only artifact IDs', async () => {
    await withNative(async client => {
      const input = { device: 'ANDROID-A', path: 'C:\\approved-transfer\\sample.apk' }
      const authorize = vi.fn(async () => {})
      const result = await client.callTool('mobile_install_app', input, authorize)
      expect(JSON.parse(String(result.content[0]?.type === 'text' && result.content[0].text))).toEqual({ name: 'mobile_install_app', arguments: input })
      expect(result.structuredContent).toEqual({ native: true })
      expect(result._meta).toEqual({ original: 'preserved' })
      expect(authorize).toHaveBeenCalledOnce()
    })
  })

  it('does not filter host tools, lifecycle tools, batch arguments, or native inventory platforms', async () => {
    await withNative(async client => {
      for (const [name, args] of [
        ['mobile_login_to_cloud_provider', {}],
        ['mobile_start_screen_recording', { device: 'ANDROID-A', timeLimit: 90 }],
        ['mobile_batch_commands', { device: 'ANDROID-A', steps: [{ name: 'mobile_install_app', arguments: { path: 'approved.apk' } }] }],
      ] as const) {
        const result = await client.callTool(name, args, async () => {})
        expect(result.isError).not.toBe(true)
      }
      const inventory = await client.callTool('mobile_list_available_devices', {}, async () => {})
      expect(inventory.content).toEqual([expect.objectContaining({ text: expect.stringContaining('IOS-SIMULATOR') })])
    })
  })

  it('requires fresh authorization on each call, rejects unknown tools, and never retries a denied operation', async () => {
    await withNative(async client => {
      const denied = vi.fn(async () => { throw new Error('Revoked') })
      await expect(client.callTool('mobile_install_app', { device: 'ANDROID-A', path: 'approved.apk' }, denied)).rejects.toThrow('Revoked')
      expect(denied).toHaveBeenCalledOnce()
      await expect(client.callTool('not-discovered', {}, async () => {})).rejects.toThrow(/discovered/)
      expect((await client.callTool('mobile_native_future_tool', { device: 'ANDROID-A', nativeOption: 'unchanged' }, async () => {})).isError).not.toBe(true)
    })
  })

  it('authorizes an immutable snapshot so a caller cannot swap the device or file after approval', async () => {
    await withNative(async client => {
      const input = { device: 'ANDROID-A', path: 'approved.apk' }
      const result = await client.callTool('mobile_install_app', input, async call => {
        input.device = 'WRONG'
        input.path = 'unapproved.apk'
        expect(Object.isFrozen(call.arguments)).toBe(true)
        expect(Object.isFrozen(call.tool.inputSchema)).toBe(true)
      })
      expect(result.content).toEqual([{ type: 'text', text: JSON.stringify({ name: 'mobile_install_app', arguments: { device: 'ANDROID-A', path: 'approved.apk' } }) }])
    })
  })

  it('preserves native tool errors without closing a healthy transport', async () => {
    await withNative(async client => {
      const result = await client.callTool('mobile_native_future_tool', { device: 'ANDROID-A', nativeOption: 'native-error' }, async () => {})
      expect(result.isError).toBe(true)
      expect((await client.listTools(async () => {})).length).toBe(6)
    })
  })

  it('does not dispatch if stopped while authorization is pending', async () => {
    await withNative(async client => {
      const abort = new AbortController()
      await expect(client.callTool('mobile_install_app', { device: 'ANDROID-A', path: 'approved.apk' }, async () => { abort.abort() }, abort.signal)).rejects.toThrow()
      expect((await client.listTools(async () => {})).length).toBe(6)
    })
  })

  it('closes on a native transport timeout without replaying or keeping a reusable ambiguous session', async () => {
    const client = new NativeMobileMcp({ nodeExecutable: process.execPath, serverScript: path.resolve('tests/helpers/native-mobile-mcp.mjs'), cwd: process.cwd(), operationTimeoutMs: 50 })
    try {
      await client.connect()
      const authorize = vi.fn(async () => {})
      await expect(client.callTool('mobile_native_future_tool', { device: 'ANDROID-A', nativeOption: 'hang' }, authorize)).rejects.toThrow(/outcome unknown, no replay/)
      expect(authorize).toHaveBeenCalledOnce()
      await expect(client.listTools(async () => {})).rejects.toThrow(/closed/)
    } finally { await client.close() }
  })

  it('refuses concurrent calls instead of interleaving stateful native operations', async () => {
    await withNative(async client => {
      let unblock!: () => void
      const pending = client.callTool('mobile_login_to_cloud_provider', {}, () => new Promise<void>(resolve => { unblock = resolve }))
      await expect(client.callTool('mobile_login_to_cloud_provider', {}, async () => {})).rejects.toThrow(/busy/)
      unblock()
      await pending
    })
  })
})
