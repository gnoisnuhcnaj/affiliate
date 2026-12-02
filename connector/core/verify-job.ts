import { createHash } from 'node:crypto'
import { z } from 'zod'

const claimSchema = z.object({
  jobId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), deviceId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  serial: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/), platform: z.enum(['tiktok', 'shopee']),
  expectedUsername: z.string().trim().min(1).max(100), fence: z.number().int().positive(),
  claimToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/), expiresAt: z.iso.datetime(),
}).strict()
export type VerifyClaim = z.infer<typeof claimSchema>
export type VerifyObservation = { outcome: 'observed'; observedUsername: string } | { outcome: 'needs_action' }
export type VerifyCompletion = VerifyObservation & { jobId: string; claimToken: string; fence: number; serial: string }
export type VerifyReceipt = { version: 1; claimHash: string; status: 'started' | 'completed' | 'acknowledged'; observation?: VerifyObservation }
export interface DeviceJobStore {
  lockDevice(serial: string): Promise<() => Promise<void>>
  read(jobId: string): Promise<VerifyReceipt | null>
  save(jobId: string, receipt: VerifyReceipt): Promise<void>
}
export interface VerifyExecutor {
  /** Exact serial must be checked again by the adapter before every actual device action. */
  inspect(claim: Readonly<VerifyClaim>, signal: AbortSignal): Promise<VerifyObservation>
}

/** No screenshots, credentials or model/provider implementation lives in this core. */
export async function executeVerifyClaim(input: unknown, dependencies: {
  store: DeviceJobStore; executor: VerifyExecutor; acknowledge: (result: VerifyCompletion) => Promise<void>
  assertAuthorized: (claim: Readonly<VerifyClaim>) => Promise<void>; now?: () => number; signal?: AbortSignal
}) {
  const claim = Object.freeze(claimSchema.parse(input))
  const now = dependencies.now ?? Date.now
  const fingerprint = createHash('sha256').update(JSON.stringify(claim)).digest('hex')
  const release = await dependencies.store.lockDevice(claim.serial)
  let uncertain = false
  try {
    const existing = await dependencies.store.read(claim.jobId)
    if (existing && existing.claimHash !== fingerprint) throw new Error('Receipt claim tidak cocok; perlu pemeriksaan operator')
    if (existing?.status === 'acknowledged') return { status: 'acknowledged' as const }
    if (existing?.status === 'started') { uncertain = true; throw new Error('Eksekusi sebelumnya belum pasti; device tidak dijalankan ulang') }
    const remaining = Date.parse(claim.expiresAt) - now()
    if (remaining <= 0 || dependencies.signal?.aborted) throw new Error('Claim kedaluwarsa atau dibatalkan')
    await dependencies.assertAuthorized(claim)
    let observation = existing?.observation
    if (!observation) {
      // Persist BEFORE invoking any device tool. A crash remains fail-closed.
      uncertain = true
      await dependencies.store.save(claim.jobId, { version: 1, claimHash: fingerprint, status: 'started' })
      const signal = AbortSignal.any([AbortSignal.timeout(Math.min(remaining, 120_000)), ...(dependencies.signal ? [dependencies.signal] : [])])
      observation = await dependencies.executor.inspect(claim, signal)
      if (signal.aborted || now() >= Date.parse(claim.expiresAt)) throw new Error('Hasil eksekusi melewati deadline; perlu pemeriksaan')
      observation = z.discriminatedUnion('outcome', [z.object({ outcome: z.literal('observed'), observedUsername: z.string().trim().min(1).max(100) }).strict(), z.object({ outcome: z.literal('needs_action') }).strict()]).parse(observation)
      await dependencies.store.save(claim.jobId, { version: 1, claimHash: fingerprint, status: 'completed', observation })
      uncertain = false
    }
    await dependencies.assertAuthorized(claim)
    await dependencies.acknowledge({ ...observation, jobId: claim.jobId, claimToken: claim.claimToken, fence: claim.fence, serial: claim.serial })
    await dependencies.store.save(claim.jobId, { version: 1, claimHash: fingerprint, status: 'acknowledged', observation })
    return { status: 'acknowledged' as const }
  } finally { if (!uncertain) await release() }
}
