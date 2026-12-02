import { createHash } from 'node:crypto'
import { z } from 'zod'
import { ConnectorFailure, type ConnectorStage } from '../core/diagnostics'
import type { DeviceJobStore } from '../core/verify-job'
import { MOBILE_TOOL_CONTRACT_VERSION } from '../protocol/mobile-tools'
import { executeMobileCommand } from '../core/mobile-command'
import type { CommandStore } from '../core/command-store'
import type { MobileMcpReadOnly } from '../core/mobile-mcp'

const jobSchema = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), serial: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/), platform: z.enum(['tiktok', 'shopee']), expectedUsername: z.string().min(1).max(100), kind: z.enum(['screenshot', 'verify_account']), generation: z.number().int().nonnegative(), claimToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/), expiresAt: z.iso.datetime() }).strict()
type Options = { origin: string; connectionId: string; token: string; store: DeviceJobStore; mcp: Pick<MobileMcpReadOnly, 'listDevices' | 'screenshot'> & Partial<Pick<MobileMcpReadOnly, 'invokeTool'>>; commandStore?: CommandStore; fetch?: typeof fetch; timeoutMs?: number; allowLoopbackHttpForTests?: boolean; now?: () => number }

/** Single-owner pilot only. Screenshots never become account or publication proof. */
export class PilotConnector {
  private readonly stopSignal = new AbortController()
  private readonly endpoint: string
  private busy = false
  private failed = false
  constructor(private readonly options: Options) {
    const origin = new URL(options.origin)
    if (origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash || (origin.protocol !== 'https:' && !(options.allowLoopbackHttpForTests && origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname)))) throw new Error('Origin connector tidak valid; HTTPS wajib')
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(options.connectionId) || !/^mb1_[A-Za-z0-9_-]{43}$/.test(options.token)) throw new Error('Credential connector tidak valid')
    if (!Number.isSafeInteger(options.timeoutMs ?? 15_000) || (options.timeoutMs ?? 15_000) < 1 || (options.timeoutMs ?? 15_000) > 30_000) throw new Error('Timeout connector tidak valid')
    this.endpoint = `${origin.origin}/api/mobile-bridge/${encodeURIComponent(options.connectionId)}`
  }
  stop() { this.stopSignal.abort() }
  private async post(body: unknown, signal: AbortSignal) {
    signal.throwIfAborted()
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(this.options.timeoutMs ?? 15_000)])
    const response = await (this.options.fetch ?? fetch)(this.endpoint, { method: 'POST', redirect: 'error', credentials: 'omit', signal: requestSignal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.options.token}` }, body: JSON.stringify(body) })
    if (!response.ok) { await response.body?.cancel(); throw response.status === 401 || response.status === 403 ? new ConnectorFailure('heartbeat', 'unauthorized') : new Error('Bridge menolak request; berhenti tanpa retry') }
    if (!response.body) throw new Error('Respons bridge kosong')
    const reader = response.body.getReader(), chunks: Uint8Array[] = []
    let total = 0
    const cancel = () => { void reader.cancel().catch(() => {}) }
    requestSignal.addEventListener('abort', cancel, { once: true })
    try {
      while (true) {
        requestSignal.throwIfAborted()
        const { value, done } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > 64 * 1024) throw new Error('Respons bridge terlalu besar')
        chunks.push(value)
      }
      requestSignal.throwIfAborted()
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
    } finally { requestSignal.removeEventListener('abort', cancel); await reader.cancel().catch(() => {}); reader.releaseLock() }
  }
  private async runTool(signal: AbortSignal, generation: number, now: () => number): Promise<boolean> {
    const invoke = this.options.mcp.invokeTool?.bind(this.options.mcp), store = this.options.commandStore
    if (!invoke || !store) return false
    const schema = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), serial: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/), tool: z.string().max(100), arguments: z.record(z.string(), z.unknown()), generation: z.number().int().nonnegative(), claimToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/), expiresAt: z.iso.datetime() }).strict()
    const { job } = z.object({ job: schema.nullable() }).strict().parse(await this.post({ action: 'claim_tool', contractVersion: MOBILE_TOOL_CONTRACT_VERSION }, signal))
    if (!job) return false
    if (job.generation !== generation || Date.parse(job.expiresAt) <= now()) throw new ConnectorFailure('claim')
    const claim = { jobId: job.id, serial: job.serial, generation, claimToken: job.claimToken }
    const authorize = async () => {
      signal.throwIfAborted()
      if (Date.parse(job.expiresAt) <= now()) throw new ConnectorFailure('checkpoint')
      z.object({ ok: z.literal(true) }).strict().parse(await this.post({ action: 'check_tool', ...claim }, signal))
    }
    const release = await this.options.store.lockDevice(job.serial)
    let uncertain = false
    try {
      const id = `${this.endpoint}/${job.id}`
      if (await store.read(id)) { uncertain = true; throw new ConnectorFailure('receipt') }
      await authorize()
      uncertain = true
      const fingerprint = createHash('sha256').update(JSON.stringify({ endpoint: this.endpoint, ...job })).digest('hex')
      await store.save(id, { version: 1, fingerprint, status: 'started' })
      const result = await executeMobileCommand(job.tool, job.arguments, { id, fingerprint, scope: { serial: job.serial, authorize }, signal, store, invoke })
      const parsed = z.object({ isError: z.boolean().optional(), content: z.array(z.discriminatedUnion('type', [z.object({ type: z.literal('text'), text: z.string().max(262_144) }).strict(), z.object({ type: z.literal('image'), mimeType: z.enum(['image/png', 'image/jpeg']), data: z.string().max(2_796_204) }).strict()])).max(8) }).passthrough().parse(result)
      await authorize()
      z.object({ ok: z.literal(true), status: z.enum(['completed', 'tool_error']) }).strict().parse(await this.post({ action: 'complete_tool', ...claim, result: { content: parsed.content, isError: parsed.isError ?? false } }, signal))
      await store.save(id, { version: 1, fingerprint, status: 'acknowledged' })
      uncertain = false
      return true
    } finally { if (!uncertain) await release() }
  }
  async runOnce(externalSignal?: AbortSignal): Promise<{ status: 'idle' | 'captured' | 'needs_action' | 'controlled' }> {
    if (this.failed) throw new ConnectorFailure('receipt')
    if (this.busy) throw new Error('Connector sedang digunakan')
    this.busy = true
    const signal = AbortSignal.any([this.stopSignal.signal, ...(externalSignal ? [externalSignal] : [])])
    const now = this.options.now ?? Date.now
    let stage: ConnectorStage = 'inventory'
    try {
      signal.throwIfAborted()
      const devices = await this.options.mcp.listDevices(async () => { signal.throwIfAborted() }, signal)
      stage = 'heartbeat'
      const heartbeat = z.object({ ok: z.literal(true), generation: z.number().int().nonnegative() }).strict().parse(await this.post({ action: 'heartbeat', devices: devices.map(device => ({ serial: device.id, name: device.name.slice(0, 100) || device.id, state: device.state === 'online' ? 'device' : 'offline' })).slice(0, 32) }, signal))
      stage = 'claim'
      if (await this.runTool(signal, heartbeat.generation, now)) return { status: 'controlled' }
      const { job } = z.object({ job: jobSchema.nullable() }).strict().parse(await this.post({ action: 'claim', kinds: ['screenshot', 'verify_account'] }, signal))
      if (!job) return { status: 'idle' }
      if (job.generation !== heartbeat.generation || Date.parse(job.expiresAt) <= now()) throw new Error('Claim kedaluwarsa atau generasi berubah')
      const claim = { jobId: job.id, claimToken: job.claimToken, serial: job.serial, platform: job.platform, generation: job.generation }
      const authorize = async () => {
        stage = 'checkpoint'
        signal.throwIfAborted()
        if (Date.parse(job.expiresAt) <= now()) throw new Error('Claim kedaluwarsa')
        z.object({ ok: z.literal(true) }).strict().parse(await this.post({ action: 'check', ...claim }, signal))
      }
      stage = 'receipt'
      const release = await this.options.store.lockDevice(job.serial)
      let uncertain = false
      try {
        const fingerprint = createHash('sha256').update(JSON.stringify({ endpoint: this.endpoint, ...job })).digest('hex')
        // Include endpoint in receipt identity; device lock remains host-wide by serial.
        const receiptId = createHash('sha256').update(`${this.endpoint}/${job.id}`).digest('hex')
        const existing = await this.options.store.read(receiptId)
        if (existing) { uncertain = existing.status !== 'acknowledged'; throw new Error('Receipt sebelumnya ada; tidak menjalankan ulang tanpa rekonsiliasi operator') }
        await authorize()
        uncertain = true
        stage = 'receipt'
        await this.options.store.save(receiptId, { version: 1, claimHash: fingerprint, status: 'started' })
        if (job.kind === 'verify_account') {
          // No screen reading or fabricated identity; platform verification is not implemented.
          stage = 'completion'
          const result = await this.post({ action: 'complete', jobId: job.id, claimToken: job.claimToken, serial: job.serial, platform: job.platform, outcome: 'needs_action' }, signal)
          z.object({ ok: z.literal(true), status: z.literal('needs_action') }).strict().parse(result)
          await this.options.store.save(receiptId, { version: 1, claimHash: fingerprint, status: 'acknowledged', observation: { outcome: 'needs_action' } })
          uncertain = false
          return { status: 'needs_action' }
        }
        const deadline = AbortSignal.any([signal, AbortSignal.timeout(Math.min(120_000, Math.max(1, Date.parse(job.expiresAt) - now())))])
        stage = 'screen'
        const image = await this.options.mcp.screenshot({ serial: job.serial, authorize: async () => { await authorize(); stage = 'screen' } }, deadline)
        deadline.throwIfAborted()
        if (image.bytes.length > 2 * 1024 * 1024 || !['image/png', 'image/jpeg'].includes(image.mimeType)) throw new Error('Screenshot tidak valid')
        await authorize()
        stage = 'completion'
        const result = await this.post({ action: 'complete_screenshot', ...claim, mimeType: image.mimeType, data: image.bytes.toString('base64') }, signal)
        z.object({ ok: z.literal(true), status: z.literal('captured') }).strict().parse(result)
        // Reuse minimal receipt format, never store screen bytes or observed identity locally.
        await this.options.store.save(receiptId, { version: 1, claimHash: fingerprint, status: 'acknowledged', observation: { outcome: 'needs_action' } })
        uncertain = false
        return { status: 'captured' }
      } finally { if (!uncertain) await release() }
    } catch (error) {
      this.failed = true
      if (signal.aborted) throw error
      throw new ConnectorFailure(stage, error instanceof ConnectorFailure ? error.code : error instanceof z.ZodError ? 'invalid_response' : 'unavailable')
    } finally { this.busy = false }
  }
}
