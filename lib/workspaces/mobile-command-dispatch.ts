import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { workspaceBridges, workspaceDevices, workspaceMobileCommands as commands } from '@/db/schema'
import { decryptSecret, encryptSecret } from '@/lib/crypto'
import { commandResultSchema } from '@/connector/core/mobile-command'
import type { VerifiedBridgeScope } from './device-jobs'
import { workspaceLaunchAuthority } from './launch-jobs'
import type { compileMobileAcceptancePolicy } from './mobile-acceptance-policy'

type Job = typeof commands.$inferSelect
type Device = typeof workspaceDevices.$inferSelect
type Proof = { jobId: string; serial: string; fence: number; claimToken: string }
type Policy = ReturnType<typeof compileMobileAcceptancePolicy>
const hash = (value: string) => createHash('sha256').update(value).digest('hex')

/** Caller must derive scope in the same transaction from a verified bridge credential. */
async function withTarget<T>(db: DbConnection, scope: VerifiedBridgeScope, jobId: string, run: (tx: DbConnection, job: Job, device: Device) => Promise<T>) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)
    const [job] = await tx.select().from(commands).where(and(eq(commands.id, jobId), eq(commands.workspaceId, scope.workspaceId), eq(commands.bridgeGeneration, scope.generation)))
    if (!job) throw new Error('Staging command unavailable')
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`device:${scope.workspaceId}:${job.deviceId}`}))`)
    const [target] = await tx.select({ device: workspaceDevices, generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt }).from(workspaceDevices)
      .innerJoin(workspaceBridges, and(eq(workspaceBridges.id, workspaceDevices.bridgeId), eq(workspaceBridges.workspaceId, scope.workspaceId)))
      .where(and(eq(workspaceDevices.id, job.deviceId), eq(workspaceDevices.workspaceId, scope.workspaceId), eq(workspaceDevices.bridgeId, scope.bridgeId)))
    if (!target || target.revokedAt || target.generation !== scope.generation) throw new Error('Staging command target changed')
    return run(tx, job, target.device)
  })
}

async function verifyCommand(tx: DbConnection, job: Job, policy: Policy, origin: string, clock: () => number) {
  await workspaceLaunchAuthority(origin, clock)(tx, job, clock())
  const expires = Date.parse(job.expiresAt)
  if (!(expires > clock())) throw new Error('Staging command expired')
  const input = { deviceId: job.deviceId, operationId: job.operationId, tool: job.tool, arguments: JSON.parse(decryptSecret(job.argumentsEncrypted)) }
  const checked = policy.authorize(input, job, clock())
  if (checked.digest !== job.digest || checked.expiresAt !== expires) throw new Error('Staging command binding changed')
  return { input, expires }
}

export function claimWorkspaceMobileCommand(db: DbConnection, scope: VerifiedBridgeScope, jobId: string, serial: string, policy: Policy, origin: string, clock = Date.now) {
  return withTarget(db, scope, jobId, async (tx, job, device) => {
    if (job.status !== 'queued' || device.activeJobId || device.serial !== serial) return null
    const { input, expires } = await verifyCommand(tx, job, policy, origin, clock)
    const deadline = Math.min(clock() + 120_000, expires)
    if (!(deadline > clock())) throw new Error('Staging command expired')
    const expiresAt = new Date(deadline).toISOString()
    const fence = device.fence + 1, claimToken = randomBytes(32).toString('base64url')
    await tx.update(workspaceDevices).set({ activeJobId: job.id, fence, leaseExpiresAt: expiresAt }).where(eq(workspaceDevices.id, device.id))
    await tx.update(commands).set({ status: 'claimed', fence, claimHash: hash(claimToken) }).where(eq(commands.id, job.id))
    return { jobId, serial, fence, claimToken, expiresAt, command: input, digest: job.digest }
  })
}

export function checkpointWorkspaceMobileCommand(db: DbConnection, scope: VerifiedBridgeScope, proof: Proof, dispatch: boolean, policy: Policy, origin: string, clock = Date.now) {
  return withTarget(db, scope, proof.jobId, async (tx, job, device) => {
    const live = () => Date.parse(device.leaseExpiresAt ?? '') > clock()
    if (device.activeJobId !== job.id || device.fence !== proof.fence || job.fence !== proof.fence || device.serial !== proof.serial ||
        job.claimHash !== hash(proof.claimToken) || !live() ||
        (dispatch ? job.status !== 'claimed' : !['claimed', 'dispatch_authorized'].includes(job.status))) throw new Error('Staging checkpoint unavailable')
    await verifyCommand(tx, job, policy, origin, clock)
    if (!live()) throw new Error('Staging checkpoint expired')
    if (dispatch) await tx.update(commands).set({ status: 'dispatch_authorized' }).where(eq(commands.id, job.id))
    return { ok: true as const }
  })
}

export function completeWorkspaceMobileCommand(db: DbConnection, scope: VerifiedBridgeScope, proof: Proof, input: unknown, clock = Date.now) {
  const parsed = commandResultSchema.parse(input)
  // Store only validated content, not arbitrary upstream metadata.
  const encoded = JSON.stringify({ isError: parsed.isError ?? false, content: parsed.content })
  if (Buffer.byteLength(encoded) > 3 * 1024 * 1024) throw new Error('Staging result too large')
  const digest = hash(encoded)
  const status = parsed.isError ? 'failed' as const : 'completed' as const
  return withTarget(db, scope, proof.jobId, async (tx, job, device) => {
    if (job.fence !== proof.fence || device.serial !== proof.serial || job.claimHash !== hash(proof.claimToken)) throw new Error('Staging completion proof mismatch')
    if (job.status === status && job.resultDigest === digest) return { status }
    if (job.status !== 'dispatch_authorized' || device.activeJobId !== job.id || device.fence !== proof.fence) throw new Error('Staging completion unavailable')
    if (!(Date.parse(device.leaseExpiresAt ?? '') > clock())) {
      await tx.update(commands).set({ status: 'unknown' }).where(eq(commands.id, job.id))
      return { status: 'unknown' as const }
    }
    await tx.update(commands).set({ status, resultDigest: digest, resultEncrypted: encryptSecret(encoded) }).where(eq(commands.id, job.id))
    await tx.update(workspaceDevices).set({ activeJobId: null, leaseExpiresAt: null }).where(eq(workspaceDevices.id, device.id))
    return { status }
  })
}

/** Expired dispatch authorization is uncertain; retain the shared device fence. */
export function expireWorkspaceMobileCommand(db: DbConnection, scope: VerifiedBridgeScope, jobId: string, clock = Date.now) {
  return withTarget(db, scope, jobId, async (tx, job, device) => {
    if (!['claimed', 'dispatch_authorized'].includes(job.status) || device.activeJobId !== job.id || device.fence !== job.fence ||
        !(Date.parse(device.leaseExpiresAt ?? '') <= clock())) return job.status
    const status = job.status === 'claimed' ? 'cancelled' : 'unknown'
    await tx.update(commands).set({ status }).where(eq(commands.id, job.id))
    if (status === 'cancelled') await tx.update(workspaceDevices).set({ activeJobId: null, leaseExpiresAt: null }).where(eq(workspaceDevices.id, device.id))
    return status
  })
}
