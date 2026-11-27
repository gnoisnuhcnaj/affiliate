import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js'
import { z } from 'zod'
import { MOBILE_TOOLS, isMobileToolName, prepareMobileToolCall } from '../protocol/mobile-tools'

export const MOBILE_MCP_RELEASE = { package: '@mobilenext/mobile-mcp', version: '1.0.17', git: 'ad3b42336d89717313af45176c48538bea6ec363', integrity: 'sha512-5oZuDfwtQk3+UtE04ckBuPlzri1n6sPAQeg++91Re4kPXoAm7Y88PaGW7fdGqGuzcipo5HyW3fAiJP6azPVLjA==' } as const
const names = { devices: 'mobile_list_available_devices', elements: 'mobile_list_elements_on_screen', screenshot: 'mobile_take_screenshot' } as const
const deviceSchema = z.object({ devices: z.array(z.object({ id: z.string().min(1).max(128), name: z.string().max(200), platform: z.enum(['android', 'ios']), type: z.enum(['real', 'emulator', 'simulator']), state: z.enum(['online', 'offline']) }).passthrough()).max(64) }).passthrough()
export interface MobileReadScope { serial: string; authorize: () => Promise<void> }
interface MobileInvokeScope extends MobileReadScope { authorizeDispatch?: () => Promise<void> }

/** Process paths come from trusted installed distribution, never website/agent arguments. */
export class MobileMcpReadOnly {
  private readonly client = new Client({ name: 'affiliate-device-connector', version: '0.1.0' }, { capabilities: {} })
  private readonly transport: StdioClientTransport
  private closed = false
  private ready = false
  private busy = false
  private discovered = new Set<string>()
  private toolSchemas = new Map<string, { properties?: Record<string, unknown>; required?: string[] }>()
  constructor(options: { nodeExecutable: string; serverScript: string; cwd: string; timeoutMs?: number; electronRunAsNode?: boolean; mobileCliExecutable?: string; adbExecutable?: string }) {
    if (![options.nodeExecutable, options.serverScript, options.cwd].every(value => path.isAbsolute(value))) throw new Error('MCP executable/script/cwd harus absolut dan dipercaya')
    if (options.mobileCliExecutable && !path.isAbsolute(options.mobileCliExecutable)) throw new Error('Mobile CLI executable harus absolut dan dipercaya')
    if (options.adbExecutable && (!path.isAbsolute(options.adbExecutable) || !['adb', 'adb.exe'].includes(path.basename(options.adbExecutable).toLowerCase()) || path.dirname(options.adbExecutable).includes(path.delimiter))) throw new Error('ADB executable harus absolut dari folder lokal yang dipercaya')
    const environment = getDefaultEnvironment()
    // Child-only PATH: no registry, system/user environment or customer installation is modified.
    if (options.adbExecutable) environment.PATH = [path.dirname(options.adbExecutable), environment.PATH].filter(Boolean).join(path.delimiter)
    this.timeout = options.timeoutMs ?? 10_000
    if (!Number.isSafeInteger(this.timeout) || this.timeout < 1 || this.timeout > 30_000) throw new Error('Timeout MCP tidak valid')
    this.transport = new StdioClientTransport({ command: options.nodeExecutable, args: [options.serverScript], cwd: options.cwd, env: { ...environment, MOBILEMCP_DISABLE_TELEMETRY: '1', ...(options.electronRunAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {}), ...(options.mobileCliExecutable ? { MOBILECLI_PATH: options.mobileCliExecutable } : {}) }, stderr: 'pipe', maxBufferSize: 4 * 1024 * 1024 })
    // Drain but never log stderr: tool diagnostics can contain screen text or credentials.
    this.transport.stderr?.on('data', () => {})
    this.transport.onerror = () => { this.closed = true }
  }
  private readonly timeout: number
  async connect() {
    try {
      await this.client.connect(this.transport, { timeout: this.timeout, maxTotalTimeout: this.timeout })
      const listed = await this.client.listTools({}, { timeout: this.timeout, maxTotalTimeout: this.timeout })
      for (const name of Object.values(names)) {
        const tool = listed.tools.find(item => item.name === name)
        if (!tool || tool.inputSchema.type !== 'object') throw new Error('Kontrak tool Mobile MCP tidak sesuai versi yang didukung')
        const properties = tool.inputSchema.properties as Record<string, unknown> | undefined
        const required = tool.inputSchema.required ?? []
        if (name !== names.devices && (!required.includes('device') || !properties || (properties.device as { type?: unknown } | undefined)?.type !== 'string')) throw new Error('Tool device tidak mendukung pinning eksplisit')
        const allowed = name === names.devices ? [] : name === names.elements ? ['device', 'format'] : ['device', 'maxSize', 'scale']
        if (required.some(field => !allowed.includes(field))) throw new Error('Tool meminta parameter yang tidak didukung')
      }
      if (listed.nextCursor) throw new Error('Daftar tool MCP parsial tidak didukung')
      this.discovered = new Set(listed.tools.filter(tool => isMobileToolName(tool.name) && tool.inputSchema.type === 'object').map(tool => tool.name))
      this.toolSchemas = new Map(listed.tools.map(tool => [tool.name, tool.inputSchema]))
      this.ready = true
    } catch { await this.close(); throw new Error('Mobile MCP tidak dapat diinisialisasi dengan kontrak yang didukung') }
  }
  private async call(name: string, args: Record<string, unknown>, signal?: AbortSignal, preserveToolError = false) {
    if (!this.ready || this.closed) throw new Error('Sesi MCP belum siap atau sudah ditutup')
    try {
      const result = await this.client.callTool({ name, arguments: args }, undefined, { signal, timeout: this.timeout, maxTotalTimeout: this.timeout, resetTimeoutOnProgress: false })
      if (result.isError && !preserveToolError) throw new Error('Tool error')
      if (Buffer.byteLength(JSON.stringify(result)) > 3 * 1024 * 1024) throw new Error('Hasil MCP terlalu besar')
      return result
    } catch { await this.close(); throw new Error('Operasi Mobile MCP gagal atau melewati batas; sesi ditutup tanpa retry') }
  }
  private text(result: Awaited<ReturnType<MobileMcpReadOnly['call']>>, limit = 256 * 1024) {
    const content = result.content
    if (!Array.isArray(content) || content.some(item => item.type !== 'text' || typeof item.text !== 'string')) throw new Error('Hasil teks MCP tidak valid')
    const text = content.map(item => String(item.text)).join('\n')
    if (Buffer.byteLength(text) > limit) throw new Error('Hasil teks MCP terlalu besar')
    return text
  }
  private async exclusive<T>(operation: () => Promise<T>) {
    if (this.busy) throw new Error('Sesi MCP sedang digunakan')
    this.busy = true
    try { return await operation() } finally { this.busy = false }
  }
  async listDevices(authorize: () => Promise<void>, signal?: AbortSignal) {
    return this.exclusive(async () => {
      await authorize()
      const listed = deviceSchema.parse(JSON.parse(this.text(await this.call(names.devices, {}, signal))))
      if (new Set(listed.devices.map(device => device.id)).size !== listed.devices.length) throw new Error('Identitas device MCP ambigu')
      return listed.devices.filter(device => device.platform === 'android' && device.type === 'real')
    })
  }
  private async assertDevice(scope: MobileReadScope, signal?: AbortSignal) {
    if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(scope.serial)) throw new Error('Serial device tidak valid')
    await scope.authorize()
    const listed = deviceSchema.parse(JSON.parse(this.text(await this.call(names.devices, {}, signal))))
    const matches = listed.devices.filter(device => device.id === scope.serial)
    if (matches.length !== 1 || matches[0].platform !== 'android' || matches[0].type !== 'real' || matches[0].state !== 'online') throw new Error('Android fisik yang dipilih tidak tersedia; tidak memakai device pengganti')
    await scope.authorize()
  }
  async readElements(scope: MobileReadScope, signal?: AbortSignal) {
    return this.exclusive(async () => { await this.assertDevice(scope, signal); return this.text(await this.call(names.elements, { device: scope.serial, format: 'text' }, signal)) })
  }
  async screenshot(scope: MobileReadScope, signal?: AbortSignal) {
    return this.exclusive(async () => {
      await this.assertDevice(scope, signal)
      const result = await this.call(names.screenshot, { device: scope.serial, maxSize: 1024 }, signal)
      const content = z.array(z.union([z.object({ type: z.literal('image'), mimeType: z.string(), data: z.string() }), z.object({ type: z.literal('text'), text: z.string() })])).max(8).parse(result.content)
      const images = content.filter(item => item.type === 'image')
      if (images.length !== 1) throw new Error('Screenshot MCP tidak valid')
      const image = images[0]
      if (image.type !== 'image' || !['image/png', 'image/jpeg'].includes(image.mimeType) || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)) throw new Error('Format screenshot tidak didukung')
      const bytes = Buffer.from(image.data, 'base64')
      if (bytes.length > 2 * 1024 * 1024 || bytes.length < 8 || bytes.toString('base64') !== image.data) throw new Error('Ukuran/encoding screenshot tidak valid')
      const png = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
      const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      if ((image.mimeType === 'image/png' && !png) || (image.mimeType === 'image/jpeg' && !jpeg)) throw new Error('Signature screenshot tidak sesuai MIME')
      return { mimeType: image.mimeType, bytes }
    })
  }
  /** Internal executor seam, never exposed without a server claim and device lock. */
  async invokeTool(name: string, input: unknown, scope: MobileInvokeScope, signal?: AbortSignal) {
    const prepared = prepareMobileToolCall(name, input, scope.serial)
    if (!isMobileToolName(name) || !this.discovered.has(name)) throw new Error('Tool not discovered in installed Mobile MCP')
    if (MOBILE_TOOLS[name].host || MOBILE_TOOLS[name].lifecycle) throw new Error('Dedicated host/resource executor required')
    const schema = this.toolSchemas.get(name)
    const deviceProperty = schema?.properties?.device as { type?: unknown } | undefined
    if (!schema?.required?.includes('device') || deviceProperty?.type !== 'string' || schema.required.some(key => !Object.hasOwn(prepared.arguments, key))) throw new Error('Discovered tool contract incompatible with explicit device routing')
    return this.exclusive(async () => {
      signal?.throwIfAborted()
      await this.assertDevice(scope, signal)
      signal?.throwIfAborted()
      await scope.authorizeDispatch?.()
      signal?.throwIfAborted()
      return this.call(prepared.name, prepared.arguments, signal, true)
    })
  }
  async close() { this.closed = true; this.ready = false; await this.client.close().catch(() => {}); await this.transport.close().catch(() => {}) }
}
