import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { agentDelegations, iamIdentities, iamPrincipalMappings, workspaceBridges, workspaceDevices, workspaceLaunchJobs } from '@/db/schema'
import { readDelegatedDevices } from '@/lib/agent-auth/delegations'
import { withAgentAccessToken } from '@/lib/agent-auth/access-tokens'
import { AGENT_CONTROL_SCOPE } from '@/lib/agent-auth/contract'
import { resolveAgentCredential } from '@/lib/agent-auth/runtime'
import { withWorkspaceTransaction } from './transaction'
import type { VerifiedBridgeScope } from './device-jobs'

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const leaseMs = 120_000
const launchInput = z.strictObject({
  deviceId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  operationId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
})

/** Internal scoped enqueue; no route advertises this operation yet. */
export async function queueWorkspaceLaunch(db: DbConnection, origin: string, token: string, input: unknown, now = Date.now()) {
  const { deviceId, operationId } = launchInput.parse(input)
  const { principal, workspaceId } = await resolveAgentCredential(db, 'access', token)
  return withWorkspaceTransaction(db, principal, workspaceId, tx => withAgentAccessToken(tx, principal, workspaceId, token, origin, now, AGENT_CONTROL_SCOPE, async (scoped, delegationId, devices) => {
    if (devices.length !== 1 || devices[0].deviceId !== deviceId) throw new Error('Device not approved for launch')
    // The grant lock taken by withAgentAccessToken is held to commit. No device or bridge lock
    // is needed at enqueue: the machine rechecks target, generation and exclusion at claim.
    const filter = and(eq(workspaceLaunchJobs.workspaceId, workspaceId), eq(workspaceLaunchJobs.delegationId, delegationId))
    const [existing] = await scoped.select({ id: workspaceLaunchJobs.id, operationId: workspaceLaunchJobs.operationId, status: workspaceLaunchJobs.status }).from(workspaceLaunchJobs).where(filter)
    if (existing) {
      if (existing.operationId !== operationId) throw new Error('Launch grant already used')
      return { jobId: existing.id, status: existing.status }
    }
    if (!devices[0].online) throw new Error('Device not online')
    const [bridge] = await scoped.select({ generation: workspaceBridges.generation }).from(workspaceDevices)
      .innerJoin(workspaceBridges, and(eq(workspaceBridges.id, workspaceDevices.bridgeId), eq(workspaceBridges.workspaceId, workspaceId)))
      .where(and(eq(workspaceDevices.id, deviceId), eq(workspaceDevices.workspaceId, workspaceId)))
    if (!bridge) throw new Error('Launch target unavailable')
    const id = nanoid()
    await scoped.insert(workspaceLaunchJobs).values({ id, workspaceId, delegationId, deviceId, operationId, bridgeGeneration: bridge.generation, createdAt: new Date(now).toISOString() })
    return { jobId: id, status: 'queued' }
  }))
}

type ClaimProof = { jobId: string; serial: string; fence: number; claimToken: string }
type Outcome = 'foreground_verified' | 'foreground_unverified'
type Job = typeof workspaceLaunchJobs.$inferSelect
// This callback must verify fresh launch authority in the supplied transaction, including
// locking the delegation with the same lock used by revoke. It must not do network I/O.
type CheckAuthority = (tx: DbConnection, job: Readonly<Pick<Job, 'workspaceId' | 'delegationId' | 'deviceId'>>, now: number) => Promise<void>

/** Machine-side grant check using only scoped records, with no access to token or session tables. */
export function workspaceLaunchAuthority(origin: string, clock = Date.now): CheckAuthority {
  return async (tx, job) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-delegation:${job.delegationId}`}))`)
    const [identity] = await tx.select({
      identityId: iamIdentities.id, issuer: iamIdentities.issuer, subject: iamIdentities.subject,
      staffId: iamPrincipalMappings.staffId, applicationId: iamPrincipalMappings.applicationId,
    }).from(agentDelegations)
      .innerJoin(iamIdentities, eq(iamIdentities.id, agentDelegations.identityId))
      .innerJoin(iamPrincipalMappings, and(eq(iamPrincipalMappings.id, agentDelegations.mappingId), eq(iamPrincipalMappings.identityId, iamIdentities.id)))
      .where(and(eq(agentDelegations.workspaceId, job.workspaceId), eq(agentDelegations.id, job.delegationId)))
    if (!identity?.subject || !identity.staffId) throw new Error('Launch authority unavailable')
    const devices = await readDelegatedDevices(tx, { ...identity, subject: identity.subject, staffId: identity.staffId, realm: 'staff' }, job.workspaceId, job.delegationId, origin, clock(), AGENT_CONTROL_SCOPE)
    if (devices.length !== 1 || devices[0].deviceId !== job.deviceId || !devices[0].online) throw new Error('Launch device no longer authorized or online')
  }
}

/** Internal only: caller must supply bridge scope from authenticated machine credentials. */
async function withLaunchTarget<T>(db: DbConnection, scope: VerifiedBridgeScope, jobId: string, run: (tx: DbConnection, job: Job, device: typeof workspaceDevices.$inferSelect) => Promise<T>) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)
    const [target] = await tx.select({ deviceId: workspaceLaunchJobs.deviceId }).from(workspaceLaunchJobs)
      .innerJoin(workspaceDevices, and(eq(workspaceDevices.workspaceId, scope.workspaceId), eq(workspaceDevices.id, workspaceLaunchJobs.deviceId), eq(workspaceDevices.bridgeId, scope.bridgeId)))
      .where(and(eq(workspaceLaunchJobs.id, jobId), eq(workspaceLaunchJobs.workspaceId, scope.workspaceId)))
    if (!target) throw new Error('Launch job unavailable')
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`device:${scope.workspaceId}:${target.deviceId}`}))`)
    const [job] = await tx.select().from(workspaceLaunchJobs).where(and(eq(workspaceLaunchJobs.id, jobId), eq(workspaceLaunchJobs.workspaceId, scope.workspaceId)))
    const [device] = await tx.select().from(workspaceDevices).where(and(eq(workspaceDevices.id, target.deviceId), eq(workspaceDevices.workspaceId, scope.workspaceId), eq(workspaceDevices.bridgeId, scope.bridgeId)))
    const [bridge] = await tx.select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt }).from(workspaceBridges).where(and(eq(workspaceBridges.id, scope.bridgeId), eq(workspaceBridges.workspaceId, scope.workspaceId)))
    if (!job || !device || job.deviceId !== device.id || !bridge || bridge.revokedAt || bridge.generation !== scope.generation || job.bridgeGeneration !== scope.generation) throw new Error('Launch target changed')
    return run(tx, job, device)
  })
}

function fresh(device: typeof workspaceDevices.$inferSelect, now: number) {
  const age = now - Date.parse(device.lastSeenAt ?? '')
  return device.state === 'device' && age >= 0 && age < 45_000
}

export function claimWorkspaceLaunch(db: DbConnection, scope: VerifiedBridgeScope, jobId: string, checkAuthority: CheckAuthority, clock = Date.now) {
  return withLaunchTarget(db, scope, jobId, async (tx, job, device) => {
    if (job.status !== 'queued' || device.activeJobId || !fresh(device, clock())) return null
    await checkAuthority(tx, job, clock())
    const now = clock()
    if (!fresh(device, now)) return null
    const claimToken = randomBytes(32).toString('base64url'), fence = device.fence + 1
    const expiresAt = new Date(now + leaseMs).toISOString()
    await tx.update(workspaceDevices).set({ activeJobId: job.id, fence, leaseExpiresAt: expiresAt }).where(eq(workspaceDevices.id, device.id))
    await tx.update(workspaceLaunchJobs).set({ status: 'claimed', claimHash: hash(claimToken), fence }).where(eq(workspaceLaunchJobs.id, job.id))
    return { jobId: job.id, serial: device.serial, claimToken, fence, expiresAt }
  })
}

export function checkpointWorkspaceLaunch(db: DbConnection, scope: VerifiedBridgeScope, proof: ClaimProof, dispatch: boolean, checkAuthority: CheckAuthority, clock = Date.now) {
  return withLaunchTarget(db, scope, proof.jobId, async (tx, job, device) => {
    assertProof(job, device, proof)
    const valid = () => {
      const now = clock()
      return device.activeJobId === job.id && device.fence === proof.fence && Date.parse(device.leaseExpiresAt ?? '') > now && fresh(device, now)
    }
    if (!valid() || (dispatch ? job.status !== 'claimed' : !['claimed', 'dispatch_authorized'].includes(job.status))) throw new Error('Launch checkpoint unavailable')
    await checkAuthority(tx, job, clock())
    if (!valid()) throw new Error('Launch checkpoint expired')
    if (dispatch) await tx.update(workspaceLaunchJobs).set({ status: 'dispatch_authorized' }).where(eq(workspaceLaunchJobs.id, job.id))
    return { ok: true as const }
  })
}

function assertProof(job: Job, device: typeof workspaceDevices.$inferSelect, proof: ClaimProof) {
  if (job.claimHash !== hash(proof.claimToken) || job.fence !== proof.fence || device.serial !== proof.serial) throw new Error('Launch proof mismatch')
}

/** A lease is not proof that a dispatched action stopped. Never make it claimable again. */
export function expireWorkspaceLaunch(db: DbConnection, scope: VerifiedBridgeScope, jobId: string, clock = Date.now) {
  return withLaunchTarget(db, scope, jobId, async (tx, job, device) => {
    if (!['claimed', 'dispatch_authorized'].includes(job.status) || device.activeJobId !== job.id || device.fence !== job.fence) return job.status
    const expiresAt = Date.parse(device.leaseExpiresAt ?? '')
    if (!Number.isFinite(expiresAt) || clock() < expiresAt) return job.status
    const status = job.status === 'claimed' ? 'cancelled' : 'unknown'
    await tx.update(workspaceLaunchJobs).set({ status }).where(eq(workspaceLaunchJobs.id, job.id))
    if (status === 'cancelled') await tx.update(workspaceDevices).set({ activeJobId: null, leaseExpiresAt: null }).where(eq(workspaceDevices.id, device.id))
    return status
  })
}

/** Completion records evidence, not authority to act; never retries a dispatch. */
export function completeWorkspaceLaunch(db: DbConnection, scope: VerifiedBridgeScope, proof: ClaimProof, outcome: Outcome, clock = Date.now) {
  if (outcome !== 'foreground_verified' && outcome !== 'foreground_unverified') throw new Error('Invalid launch outcome')
  return withLaunchTarget(db, scope, proof.jobId, async (tx, job, device) => {
    assertProof(job, device, proof)
    if (job.status === outcome) return { status: outcome }
    if (job.status !== 'dispatch_authorized' || device.activeJobId !== job.id || device.fence !== proof.fence) throw new Error('Launch completion unavailable')
    const status = Date.parse(device.leaseExpiresAt ?? '') > clock() ? outcome : 'unknown'
    await tx.update(workspaceLaunchJobs).set({ status }).where(eq(workspaceLaunchJobs.id, job.id))
    if (status !== 'unknown') await tx.update(workspaceDevices).set({ activeJobId: null, leaseExpiresAt: null }).where(eq(workspaceDevices.id, device.id))
    return { status }
  })
}
