import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js'
import { CallToolResultSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js'

export interface NativeMobileMcpOptions {
  nodeExecutable: string
  serverScript: string
  cwd: string
  electronRunAsNode?: boolean
  mobileCliExecutable?: string
  adbExecutable?: string
  /** Native cloud allocation/recording can legitimately outlive the discovery deadline. */
  operationTimeoutMs?: number
}

export interface NativeMobileCall {
  readonly tool: Tool
  readonly arguments: Readonly<Record<string, unknown>>
}

/** The caller must enforce fresh host/device authority, path access and confirmations.
 * This transport is not a website endpoint or an authorization policy. Upstream schemas,
 * arguments, batch semantics and tool results are deliberately not reimplemented here.
 */
export type AuthorizeNativeMobileCall = (call: NativeMobileCall) => Promise<void>

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

export class NativeMobileMcp {
  private readonly client = new Client({ name: 'affiliate-native-mobile-transport', version: '0.1.0' })
  private readonly transport: StdioClientTransport
  private readonly operationTimeoutMs: number
  private tools = new Map<string, Tool>()
  private ready = false
  private closed = false
  private busy = false

  constructor(options: NativeMobileMcpOptions) {
    if (![options.nodeExecutable, options.serverScript, options.cwd].every(value => path.isAbsolute(value))) throw new Error('Trusted absolute runtime paths required')
    if (options.mobileCliExecutable && !path.isAbsolute(options.mobileCliExecutable)) throw new Error('Trusted absolute MobileCLI path required')
    if (options.adbExecutable && (!path.isAbsolute(options.adbExecutable) || !['adb', 'adb.exe'].includes(path.basename(options.adbExecutable).toLowerCase()) || path.dirname(options.adbExecutable).includes(path.delimiter))) throw new Error('Trusted absolute ADB path required')
    this.operationTimeoutMs = options.operationTimeoutMs ?? 120_000
    if (!Number.isSafeInteger(this.operationTimeoutMs) || this.operationTimeoutMs < 1 || this.operationTimeoutMs > 1_800_000) throw new Error('Invalid native operation deadline')
    const env = getDefaultEnvironment()
    if (options.adbExecutable) env.PATH = [path.dirname(options.adbExecutable), env.PATH].filter(Boolean).join(path.delimiter)
    this.transport = new StdioClientTransport({
      command: options.nodeExecutable, args: [options.serverScript], cwd: options.cwd,
      env: { ...env, MOBILEMCP_DISABLE_TELEMETRY: '1', ...(options.electronRunAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {}), ...(options.mobileCliExecutable ? { MOBILECLI_PATH: options.mobileCliExecutable } : {}) },
      stderr: 'pipe', maxBufferSize: 16 * 1024 * 1024,
    })
    this.transport.stderr?.on('data', () => {}) // Never log screen contents, paths or credentials.
    this.transport.onclose = () => { this.closed = true; this.ready = false }
  }

  async connect(signal?: AbortSignal): Promise<void> {
    if (this.ready || this.closed || this.busy) throw new Error('Native transport already started or closed')
    this.busy = true
    try {
      const request = { signal, timeout: 10_000, maxTotalTimeout: 10_000 }
      await this.client.connect(this.transport, request)
      let cursor: string | undefined
      const seen = new Set<string>()
      const tools = new Map<string, Tool>()
      do {
        signal?.throwIfAborted()
        const page = await this.client.listTools(cursor ? { cursor } : {}, request)
        for (const tool of page.tools) {
          if (tools.has(tool.name)) throw new Error('Duplicate upstream tool')
          tools.set(tool.name, freeze(structuredClone(tool)))
          if (tools.size > 512) throw new Error('Upstream discovery exceeds transport budget')
        }
        cursor = page.nextCursor
        if (cursor !== undefined) {
          if (seen.has(cursor) || seen.size >= 64) throw new Error('Invalid upstream pagination')
          seen.add(cursor)
        }
      } while (cursor !== undefined)
      if (!tools.size) throw new Error('Upstream exposes no tools')
      this.tools = tools
      this.ready = true
    } catch {
      await this.close()
      throw new Error('Native Mobile MCP discovery failed; no dispatch')
    } finally { this.busy = false }
  }

  private assertReady(signal?: AbortSignal) {
    signal?.throwIfAborted()
    if (!this.ready || this.closed) throw new Error('Native Mobile MCP session closed or not ready')
  }

  async listTools(authorize: () => Promise<void>, signal?: AbortSignal): Promise<Tool[]> {
    this.assertReady(signal)
    await authorize()
    this.assertReady(signal)
    return structuredClone([...this.tools.values()])
  }

  async callTool(name: string, input: Record<string, unknown>, authorize: AuthorizeNativeMobileCall, signal?: AbortSignal): Promise<CallToolResult> {
    this.assertReady(signal)
    if (this.busy) throw new Error('Native Mobile MCP session busy')
    const tool = this.tools.get(name)
    if (!tool) throw new Error('Tool not discovered in native Mobile MCP')
    // Snapshot before authorization; the policy and dispatch see exactly the same arguments.
    const args = freeze(structuredClone(input))
    this.busy = true
    try {
      await authorize(freeze({ tool, arguments: args }))
      this.assertReady(signal)
      try {
        const result = await this.client.callTool({ name, arguments: args }, CallToolResultSchema, { signal, timeout: this.operationTimeoutMs, maxTotalTimeout: this.operationTimeoutMs, resetTimeoutOnProgress: false })
        return CallToolResultSchema.parse(result)
      } catch {
        // Caller-aborted read-only screenshot timeouts must not tear down the shared transport
        // for concurrent devices; internal deadlines and mutating RPC failures still fail closed.
        if (name === 'mobile_take_screenshot' && signal?.aborted && !this.closed) {
          throw new Error('Native Mobile MCP screenshot aborted by caller')
        }
        await this.close()
        throw new Error('Native Mobile MCP transport failed; outcome unknown, no replay')
      }
    } finally { this.busy = false }
  }

  async close(): Promise<void> {
    this.closed = true
    this.ready = false
    await this.client.close().catch(() => {})
    await this.transport.close().catch(() => {})
  }
}
