import { z } from 'zod'

import { workspaceLaunchClaimSchema } from './workspace-launch'
import { workspaceMobileClaimSchema } from './workspace-mobile-executor'
import type { MobileCommandResult } from './mobile-command'

type LaunchClaim = z.infer<typeof workspaceLaunchClaimSchema>
type LaunchOutcome = 'foreground_verified' | 'foreground_unverified'
const ok = z.strictObject({ ok: z.literal(true) })
type InventoryDevice = { id: string; name: string; state: 'online' | 'offline' }
const bridgeIdSchema = z.string().regex(/^[A-Za-z0-9_-]{21}$/)
const serialSchema = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/)
const deviceState = z.enum(['online', 'offline'])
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
  return createClient(origin, bridgeId, send, 'workspace-inventory', deployment === 'internal' ? '/api/internal-inventory/bridge' : undefined).inventory
}

export function createWorkspaceLaunchClient(origin: string, bridgeId: string, send: typeof fetch = fetch) {
  const client = createClient(origin, bridgeId, send, 'workspace-launch')
  return { ...client.inventory, ...client.launch }
}

export function createWorkspaceMobileClient(origin: string, bridgeId: string, send: typeof fetch = fetch) {
  const client = createClient(origin, bridgeId, send, 'workspace-mobile')
  return { ...client.inventory, ...client.mobile }
}

function createClient(origin: string, bridgeId: string, send: typeof fetch, route: 'workspace-inventory' | 'workspace-launch' | 'workspace-mobile', endpointPath?: '/api/internal-inventory/bridge') {
  const url = new URL(origin)
  if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password) throw new Error('Canonical HTTPS origin required')
  bridgeIdSchema.parse(bridgeId)
  const endpoint = `${url.origin}${endpointPath ?? `/api/staging/${route}`}`
  const responseLimit = route === 'workspace-mobile' ? 64 * 1024 : 8192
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
  const inventory = {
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
      const devices = selected.map(device => ({ serial, name: z.string().trim().min(1).max(100).parse(device.name), state: deviceState.parse(device.state) === 'online' ? 'device' : 'offline' }))
      await post({ action: 'heartbeat', devices }, ok, token, signal)
    },
  }
  const proof = ({ jobId, serial, claimToken, fence }: LaunchClaim) => ({ jobId, serial, claimToken, fence })
  function assertToken(token: string) {
    if (!tokenMatches(token)) throw new Error('Invalid launch credential')
  }
  const mobile = {
    async poll(token: string, selectedSerial: string) {
      assertToken(token)
      const serial = serialSchema.parse(selectedSerial)
      const { job } = await post({ action: 'poll_mobile', serial }, z.strictObject({ job: workspaceMobileClaimSchema.nullable() }), token)
      if (job && job.serial !== serial) throw new Error('Claim does not match selected device')
      return job
    },
    async check(token: string, claim: LaunchClaim) {
      assertToken(token)
      await post({ action: 'check_mobile', ...proof(claim) }, ok, token)
    },
    async authorizeDispatch(token: string, claim: LaunchClaim) {
      assertToken(token)
      await post({ action: 'authorize_mobile', ...proof(claim) }, ok, token)
    },
    async complete(token: string, claim: LaunchClaim, result: MobileCommandResult) {
      assertToken(token)
      await post({ action: 'complete_mobile', ...proof(claim), result }, z.strictObject({ status: z.literal(result.isError ? 'failed' : 'completed') }), token)
    },
  }
  return { inventory, mobile, launch: {
    async poll(token: string, selectedSerial: string) {
      assertToken(token)
      const serial = serialSchema.parse(selectedSerial)
      const { job } = await post({ action: 'poll_launch', serial }, z.strictObject({ job: workspaceLaunchClaimSchema.nullable() }), token)
      if (job && job.serial !== serial) throw new Error('Claim does not match selected device')
      return job
    },
    async check(token: string, claim: LaunchClaim) {
      assertToken(token)
      await post({ action: 'check_launch', ...proof(claim) }, ok, token)
    },
    async authorizeDispatch(token: string, claim: LaunchClaim) {
      assertToken(token)
      await post({ action: 'authorize_launch', ...proof(claim) }, ok, token)
    },
    async complete(token: string, claim: LaunchClaim, outcome: LaunchOutcome) {
      assertToken(token)
      await post({ action: 'complete_launch', ...proof(claim), outcome }, z.strictObject({ status: z.literal(outcome) }), token)
    },
  } }
}
