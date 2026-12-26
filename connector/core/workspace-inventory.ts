import { z } from 'zod'

const ok = z.strictObject({ ok: z.literal(true) })
export type InventoryDevice = { id: string; name: string; state: 'online' | 'offline' | 'unauthorized' }
const bridgeIdSchema = z.string().regex(/^[A-Za-z0-9_-]{21}$/)
const serialSchema = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/)
const deviceState = z.enum(['online', 'offline', 'unauthorized'])
const reportedState = { online: 'device', offline: 'offline', unauthorized: 'unauthorized' } as const
const pairingCode = z.string().regex(/^wpair_[A-Za-z0-9_-]{32}$/)
const pairResponse = z.strictObject({
  token: z.string().regex(/^wbridge_[A-Za-z0-9_-]{21}_[A-Za-z0-9_-]{43}$/),
  bridgeId: bridgeIdSchema,
  workspaceId: z.string().min(1).max(100),
  generation: z.number().int().positive(),
})

/** Only internal status heartbeats may be retried; never pairing, staging or device jobs. */
export class TemporaryHeartbeatError extends Error {}

/** No job polling or device action. Caller supplies an operator-selected physical Android. */
export function createWorkspaceInventoryClient(origin: string, bridgeId: string, send: typeof fetch = fetch, deployment: 'staging' | 'internal' = 'staging') {
  const url = new URL(origin)
  if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password) throw new Error('Canonical HTTPS origin required')
  bridgeIdSchema.parse(bridgeId)
  const endpointPath = deployment === 'internal' ? '/api/internal-inventory/bridge' : undefined
  const endpoint = `${url.origin}${endpointPath ?? '/api/staging/workspace-inventory'}`
  const responseLimit = 8192
  async function post<T>(body: object, schema: z.ZodType<T>, token?: string, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const deadline = AbortSignal.any([AbortSignal.timeout(20_000), ...(signal ? [signal] : [])])
    const heartbeat = endpointPath === '/api/internal-inventory/bridge' && 'action' in body && body.action === 'heartbeat'
    const response = await send(endpoint, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: deadline,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }).catch((error: unknown) => {
      signal?.throwIfAborted()
      const cause = error instanceof Error ? error.cause : null
      const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : null
      if (heartbeat && (deadline.aborted || ['ENETUNREACH', 'EHOSTUNREACH', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET'].includes(String(code)))) throw new TemporaryHeartbeatError('Jaringan belum tersedia')
      throw error
    })
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {})
      if (heartbeat && [408, 502, 503, 504].includes(response.status)) throw new TemporaryHeartbeatError(`Heartbeat sementara gagal (HTTP ${response.status})`)
      // Status only: never echo a server body, which may describe private state.
      throw new Error(`Inventory request rejected (HTTP ${response.status})`)
    }
    const reader = response.body.getReader()
    const cancel = () => { void reader.cancel().catch(() => {}) }
    deadline.addEventListener('abort', cancel, { once: true })
    const chunks: Uint8Array[] = []
    let bytes = 0
    try {
      while (true) {
        deadline.throwIfAborted()
        const part = await reader.read()
        if (part.done) break
        bytes += part.value.byteLength
        if (bytes > responseLimit) throw new Error('Inventory response too large')
        chunks.push(part.value)
      }
      deadline.throwIfAborted()
      return schema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    } finally {
      deadline.removeEventListener('abort', cancel)
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
  }
  const tokenMatches = (token: string) => token.startsWith(`wbridge_${bridgeId}_`) && /^wbridge_[A-Za-z0-9_-]{21}_[A-Za-z0-9_-]{43}$/.test(token)
  return {
    async pair(code: string) {
      const result = await post({ action: 'pair', bridgeId, code: pairingCode.parse(code) }, pairResponse)
      if (result.bridgeId !== bridgeId || !tokenMatches(result.token)) throw new Error('Unexpected inventory credential')
      return result
    },
    async heartbeat(token: string, selectedSerial: string, inventory: readonly InventoryDevice[], signal?: AbortSignal) {
      if (!tokenMatches(token)) throw new Error('Invalid inventory credential')
      const serial = serialSchema.parse(selectedSerial)
      const selected = inventory.filter(device => device.id === serial)
      if (selected.length > 1) throw new Error('Ambiguous selected device')
      const devices = selected.map(device => ({ serial, name: z.string().trim().min(1).max(100).parse(device.name), state: reportedState[deviceState.parse(device.state)] }))
      await post({ action: 'heartbeat', devices }, ok, token, signal)
    },
    async heartbeatDevices(token: string, inventory: readonly InventoryDevice[], signal?: AbortSignal) {
      if (!tokenMatches(token)) throw new Error('Invalid inventory credential')
      const seen = new Set<string>()
      const devices: Array<{ serial: string; name: string; state: 'device' | 'offline' | 'unauthorized' }> = []
      for (const device of inventory) {
        const serial = serialSchema.parse(device.id)
        if (seen.has(serial)) continue
        seen.add(serial)
        devices.push({
          serial,
          name: z.string().trim().min(1).max(100).parse(device.name),
          state: reportedState[deviceState.parse(device.state)],
        })
        if (devices.length >= 32) break
      }
      await post({ action: 'heartbeat', devices }, ok, token, signal)
    },
  }
}
