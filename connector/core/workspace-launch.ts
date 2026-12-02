import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { CommandStore } from './command-store'
import type { DeviceJobStore } from './verify-job'
import type { MobileMcpReadOnly } from './mobile-mcp'

export const STAGING_LAUNCH_PACKAGE = 'com.ss.android.ugc.trill'
export const workspaceLaunchClaimSchema = z.strictObject({
  jobId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  serial: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/),
  claimToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  fence: z.number().int().positive(),
  expiresAt: z.iso.datetime(),
})
type Claim = Readonly<z.infer<typeof workspaceLaunchClaimSchema>>
const foreground = z.object({ isError: z.literal(false).optional(), content: z.tuple([z.object({ type: z.literal('text'), text: z.string().max(1024) })]) })
const tiktokForeground = /^Foreground app: [^\r\n()]+ \(com\.ss\.android\.ugc\.trill\)(?:, activity: [A-Za-z0-9_.$]+)?$/

/** Internal executor only. A lost completion may be delivered again, never a launch. */
export async function executeWorkspaceLaunch(input: unknown, deps: {
  selectedSerial: string
  store: CommandStore
  deviceStore: Pick<DeviceJobStore, 'lockDevice'>
  mcp: Pick<MobileMcpReadOnly, 'invokeTool'>
  check: (claim: Claim) => Promise<void>
  authorizeDispatch: (claim: Claim) => Promise<void>
  acknowledge: (claim: Claim, outcome: 'foreground_verified' | 'foreground_unverified') => Promise<void>
  signal?: AbortSignal
  now?: () => number
}) {
  const claim = Object.freeze(workspaceLaunchClaimSchema.parse(input))
  if (claim.serial !== deps.selectedSerial) throw new Error('Claim does not match selected device')
  const now = deps.now ?? Date.now
  const deadline = Date.parse(claim.expiresAt)
  const fingerprint = createHash('sha256').update(JSON.stringify(claim)).digest('hex')
  const id = `workspace-launch:${claim.jobId}`
  const release = await deps.deviceStore.lockDevice(claim.serial)
  let uncertain = false
  try {
    const receipt = await deps.store.read(id)
    if (receipt && receipt.fingerprint !== fingerprint) { uncertain = true; throw new Error('Claim receipt mismatch') }
    if (receipt?.status === 'started') { uncertain = true; throw new Error('Previous launch is uncertain; no replay') }
    if (receipt?.status === 'acknowledged') return
    const check = async () => {
      deps.signal?.throwIfAborted()
      if (now() >= deadline) throw new Error('Claim expired')
      await deps.check(claim)
      deps.signal?.throwIfAborted()
      if (now() >= deadline) throw new Error('Claim expired')
    }
    let outcome = receipt?.status === 'foreground_verified' || receipt?.status === 'foreground_unverified' ? receipt.status : undefined
    if (!outcome) {
      await check()
      const remaining = deadline - now()
      if (remaining <= 0) throw new Error('Claim expired')
      const timeout = AbortSignal.timeout(Math.min(remaining, 120_000))
      const signal = deps.signal ? AbortSignal.any([timeout, deps.signal]) : timeout
      uncertain = true
      await deps.store.save(id, { version: 1, fingerprint, status: 'started' })
      const scope = { serial: claim.serial, authorize: check }
      let requested = false, authorized = false
      const authorizeDispatch = async () => {
        if (requested) throw new Error('Dispatch authorization cannot be retried')
        requested = true
        signal.throwIfAborted()
        if (now() >= deadline) throw new Error('Claim expired')
        await deps.authorizeDispatch(claim)
        signal.throwIfAborted()
        if (now() >= deadline) throw new Error('Claim expired')
        authorized = true
      }
      const launched = await deps.mcp.invokeTool('mobile_launch_app', { packageName: STAGING_LAUNCH_PACKAGE }, { ...scope, authorizeDispatch }, signal)
      if (!authorized) throw new Error('Launch adapter did not confirm dispatch authorization')
      const result = launched.isError ? null : foreground.safeParse(await deps.mcp.invokeTool('mobile_get_foreground_app', {}, scope, signal))
      signal.throwIfAborted()
      outcome = result?.success && tiktokForeground.test(result.data.content[0].text) ? 'foreground_verified' : 'foreground_unverified'
      await deps.store.save(id, { version: 1, fingerprint, status: outcome })
      uncertain = false
    }
    await deps.acknowledge(claim, outcome)
    await deps.store.save(id, { version: 1, fingerprint, status: 'acknowledged' })
  } finally {
    if (!uncertain) await release()
  }
}
