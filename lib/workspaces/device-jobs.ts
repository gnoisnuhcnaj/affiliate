import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { accounts, workspaceBridges, workspaceDeviceBindings, workspaceDeviceJobs, workspaceDevices } from '@/db/schema'
import { requireWorkspacePermission } from './access'
import type { VerifiedWorkspacePrincipal } from './context'
import { isMobileMcpPlatform } from '@/lib/device-slot-types'
import { WorkspaceConflictError, WorkspaceNotFoundError, WorkspaceInputError } from './errors'
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const normalize = (value: string) => value.trim().replace(/^@/, '').toLowerCase()
const activeStatuses = ['queued', 'running', 'unknown']
const accountIdentityColumns = { id: accounts.id, workspaceId: accounts.workspaceId, platform: accounts.platform, username: accounts.username, status: accounts.status, automateTool: accounts.automateTool, archivedAt: accounts.archivedAt }
const validScope = (scope: VerifiedBridgeScope) => {
  if (!scope.workspaceId || !scope.bridgeId || !Number.isSafeInteger(scope.generation) || scope.generation < 1) throw new WorkspaceInputError('Scope bridge tidak valid')
}
const deviceLock = (workspaceId: string, deviceId: string) => sql`select pg_advisory_xact_lock(hashtext(${`device:${workspaceId}:${deviceId}`}))`

/** Browser-side service only; machine credential -> workspace scope adapter is a separate release gate. */
export async function queueWorkspaceDeviceCheck(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, accountId: string, now = Date.now()) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', 'manage')
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`device-account:${workspaceId}:${accountId}`}))`)
    const [binding] = await tx.select().from(workspaceDeviceBindings).where(and(eq(workspaceDeviceBindings.workspaceId, workspaceId), eq(workspaceDeviceBindings.accountId, accountId)))
    if (!binding) throw new WorkspaceNotFoundError('Akun belum dipetakan ke device')
    const [target] = await tx.select({ device: workspaceDevices, bridge: workspaceBridges, account: accountIdentityColumns }).from(workspaceDevices)
      .innerJoin(workspaceBridges, and(eq(workspaceBridges.id, workspaceDevices.bridgeId), eq(workspaceBridges.workspaceId, workspaceId)))
      .innerJoin(accounts, and(eq(accounts.id, accountId), eq(accounts.workspaceId, workspaceId)))
      .where(and(eq(workspaceDevices.id, binding.deviceId), eq(workspaceDevices.workspaceId, workspaceId)))
    if (!target || target.bridge.revokedAt || target.account.archivedAt || target.account.status !== 'active' || target.account.automateTool !== 'mobile-mcp' || !isMobileMcpPlatform(target.account.platform)) throw new WorkspaceConflictError('Target akun/device tidak siap')
    const [existing] = await tx.select().from(workspaceDeviceJobs).where(and(eq(workspaceDeviceJobs.workspaceId, workspaceId), eq(workspaceDeviceJobs.accountId, accountId), inArray(workspaceDeviceJobs.status, activeStatuses))).limit(1)
    if (existing) return { jobId: existing.id, status: existing.status }
    const id = nanoid()
    await tx.insert(workspaceDeviceJobs).values({ id, workspaceId, deviceId: binding.deviceId, accountId, bindingRevision: binding.revision, bridgeGeneration: target.bridge.generation, expectedUsername: target.account.username, platform: target.account.platform, createdAt: new Date(now).toISOString() })
    return { jobId: id, status: 'queued' }
  })
}

/** Scope must already come from authenticated machine credential, never raw request workspace IDs. */
export interface VerifiedBridgeScope { workspaceId: string; bridgeId: string; generation: number }
export async function claimWorkspaceDeviceCheck(db: DbConnection, scope: VerifiedBridgeScope, jobId: string, now = Date.now()) {
  validScope(scope)
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)
    const [job] = await tx.select().from(workspaceDeviceJobs).where(and(eq(workspaceDeviceJobs.id, jobId), eq(workspaceDeviceJobs.workspaceId, scope.workspaceId)))
    if (!job || job.status !== 'queued') return null
    await tx.execute(deviceLock(scope.workspaceId, job.deviceId))
    const [current] = await tx.select().from(workspaceDeviceJobs).where(and(eq(workspaceDeviceJobs.id, jobId), eq(workspaceDeviceJobs.workspaceId, scope.workspaceId)))
    const [target] = await tx.select({ device: workspaceDevices, bridge: workspaceBridges }).from(workspaceDevices).innerJoin(workspaceBridges, and(eq(workspaceBridges.id, workspaceDevices.bridgeId), eq(workspaceBridges.workspaceId, scope.workspaceId))).where(and(eq(workspaceDevices.id, job.deviceId), eq(workspaceDevices.workspaceId, scope.workspaceId)))
    if (!current || current.status !== 'queued' || !target || target.bridge.id !== scope.bridgeId || target.bridge.generation !== scope.generation || target.bridge.generation !== job.bridgeGeneration || target.bridge.revokedAt || target.device.state !== 'device' || !target.device.lastSeenAt || now - Date.parse(target.device.lastSeenAt) >= 45_000 || !Number.isFinite(Date.parse(target.device.lastSeenAt))) return null
    // Expired/unconfirmed jobs retain the device lock; expiry is not proof the old writer stopped.
    if (target.device.activeJobId) return null
    const [binding] = await tx.select().from(workspaceDeviceBindings).where(and(eq(workspaceDeviceBindings.workspaceId, scope.workspaceId), eq(workspaceDeviceBindings.accountId, job.accountId)))
    const [account] = await tx.select(accountIdentityColumns).from(accounts).where(and(eq(accounts.workspaceId, scope.workspaceId), eq(accounts.id, job.accountId)))
    if (!binding || binding.deviceId !== job.deviceId || binding.revision !== job.bindingRevision || !account || account.archivedAt || account.status !== 'active' || account.username !== job.expectedUsername || account.platform !== job.platform || account.automateTool !== 'mobile-mcp') throw new WorkspaceConflictError('Pemetaan target berubah')
    const claimToken = randomBytes(32).toString('base64url'), fence = target.device.fence + 1
    await tx.update(workspaceDevices).set({ activeJobId: job.id, fence, leaseExpiresAt: new Date(now + 120_000).toISOString() }).where(and(eq(workspaceDevices.id, job.deviceId), eq(workspaceDevices.workspaceId, scope.workspaceId)))
    await tx.update(workspaceDeviceJobs).set({ status: 'running', fence, claimHash: hash(claimToken) }).where(and(eq(workspaceDeviceJobs.id, job.id), eq(workspaceDeviceJobs.workspaceId, scope.workspaceId)))
    return { jobId: job.id, deviceId: job.deviceId, serial: target.device.serial, platform: job.platform, expectedUsername: job.expectedUsername, fence, claimToken, expiresAt: new Date(now + 120_000).toISOString() }
  })
}

/** Bounded polling selects only this bridge's devices, never another host in the workspace. */
export async function pollWorkspaceDeviceCheck(db: DbConnection, scope: VerifiedBridgeScope, now = Date.now()) {
  validScope(scope)
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)
    const candidates = await tx.select({ id: workspaceDeviceJobs.id }).from(workspaceDeviceJobs)
      .innerJoin(workspaceDevices, and(eq(workspaceDevices.id, workspaceDeviceJobs.deviceId), eq(workspaceDevices.workspaceId, scope.workspaceId), eq(workspaceDevices.bridgeId, scope.bridgeId)))
      .where(and(eq(workspaceDeviceJobs.workspaceId, scope.workspaceId), eq(workspaceDeviceJobs.status, 'queued')))
      .orderBy(asc(workspaceDeviceJobs.createdAt), asc(workspaceDeviceJobs.id)).limit(32)
    for (const candidate of candidates) {
      const claim = await claimWorkspaceDeviceCheck(tx, scope, candidate.id, now)
      if (claim) return claim
    }
    return null
  })
}

/** Read-only checkpoint immediately before an executor performs a device action. */
export async function assertWorkspaceDeviceClaim(db: DbConnection, scope: VerifiedBridgeScope, input: { jobId: string; claimToken: string; fence: number; serial: string }, now = Date.now()) {
  validScope(scope)
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)
    const [job] = await tx.select().from(workspaceDeviceJobs).where(and(eq(workspaceDeviceJobs.id, input.jobId), eq(workspaceDeviceJobs.workspaceId, scope.workspaceId)))
    if (!job) throw new WorkspaceNotFoundError()
    await tx.execute(deviceLock(scope.workspaceId, job.deviceId))
    const [target] = await tx.select({ device: workspaceDevices, bridge: workspaceBridges }).from(workspaceDevices).innerJoin(workspaceBridges, and(eq(workspaceBridges.id, workspaceDevices.bridgeId), eq(workspaceBridges.workspaceId, scope.workspaceId))).where(and(eq(workspaceDevices.id, job.deviceId), eq(workspaceDevices.workspaceId, scope.workspaceId)))
    if (!target || job.status !== 'running' || job.claimHash !== hash(input.claimToken) || job.fence !== input.fence || target.device.fence !== input.fence || target.device.activeJobId !== job.id || target.device.serial !== input.serial || target.device.state !== 'device' || target.bridge.id !== scope.bridgeId || target.bridge.revokedAt || target.bridge.generation !== scope.generation || job.bridgeGeneration !== scope.generation || !target.device.leaseExpiresAt || !Number.isFinite(Date.parse(target.device.leaseExpiresAt)) || now >= Date.parse(target.device.leaseExpiresAt)) throw new WorkspaceConflictError('Claim device tidak lagi berlaku')
    const [binding] = await tx.select().from(workspaceDeviceBindings).where(and(eq(workspaceDeviceBindings.workspaceId, scope.workspaceId), eq(workspaceDeviceBindings.accountId, job.accountId)))
    const [account] = await tx.select(accountIdentityColumns).from(accounts).where(and(eq(accounts.workspaceId, scope.workspaceId), eq(accounts.id, job.accountId)))
    if (!binding || binding.deviceId !== job.deviceId || binding.revision !== job.bindingRevision || !account || account.archivedAt || account.status !== 'active' || account.username !== job.expectedUsername || account.platform !== job.platform || account.automateTool !== 'mobile-mcp') throw new WorkspaceConflictError('Pemetaan target berubah')
    return { ok: true, expiresAt: target.device.leaseExpiresAt }
  })
}

export async function completeWorkspaceDeviceCheck(db: DbConnection, scope: VerifiedBridgeScope, input: { jobId: string; claimToken: string; fence: number; serial: string; outcome: 'observed' | 'needs_action'; observedUsername?: string }, now = Date.now()) {
  validScope(scope)
  if (!/^[A-Za-z0-9_-]{43}$/.test(input.claimToken) || !Number.isSafeInteger(input.fence) || input.fence < 1 || !['observed', 'needs_action'].includes(input.outcome)) throw new WorkspaceInputError('Hasil pemeriksaan tidak valid')
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)
    const [job] = await tx.select().from(workspaceDeviceJobs).where(and(eq(workspaceDeviceJobs.id, input.jobId), eq(workspaceDeviceJobs.workspaceId, scope.workspaceId)))
    if (!job) throw new WorkspaceNotFoundError()
    await tx.execute(deviceLock(scope.workspaceId, job.deviceId))
    const [current] = await tx.select().from(workspaceDeviceJobs).where(and(eq(workspaceDeviceJobs.id, job.id), eq(workspaceDeviceJobs.workspaceId, scope.workspaceId)))
    const [target] = await tx.select({ device: workspaceDevices, bridge: workspaceBridges }).from(workspaceDevices).innerJoin(workspaceBridges, and(eq(workspaceBridges.id, workspaceDevices.bridgeId), eq(workspaceBridges.workspaceId, scope.workspaceId))).where(and(eq(workspaceDevices.id, job.deviceId), eq(workspaceDevices.workspaceId, scope.workspaceId)))
    if (!current || !target || target.bridge.id !== scope.bridgeId || target.bridge.revokedAt || target.bridge.generation !== scope.generation || current.bridgeGeneration !== scope.generation || current.claimHash !== hash(input.claimToken) || current.fence !== input.fence || target.device.fence !== input.fence || target.device.serial !== input.serial) throw new WorkspaceConflictError('Claim/device/generation tidak cocok')
    const resultHash = hash(JSON.stringify([input.outcome, input.observedUsername ?? '', input.fence, input.serial]))
    if (current.resultHash === resultHash) return { status: current.status }
    if (current.status !== 'running' || target.device.activeJobId !== job.id) throw new WorkspaceConflictError('Job sudah berubah')
    if (!target.device.leaseExpiresAt || !Number.isFinite(Date.parse(target.device.leaseExpiresAt)) || now >= Date.parse(target.device.leaseExpiresAt)) {
      await tx.update(workspaceDeviceJobs).set({ status: 'unknown' }).where(eq(workspaceDeviceJobs.id, job.id))
      return { status: 'unknown' }
    }
    const [binding] = await tx.select().from(workspaceDeviceBindings).where(and(eq(workspaceDeviceBindings.workspaceId, scope.workspaceId), eq(workspaceDeviceBindings.accountId, job.accountId)))
    const [account] = await tx.select(accountIdentityColumns).from(accounts).where(and(eq(accounts.workspaceId, scope.workspaceId), eq(accounts.id, job.accountId)))
    if (!binding || binding.deviceId !== job.deviceId || binding.revision !== job.bindingRevision || !account || account.archivedAt || account.status !== 'active' || account.platform !== job.platform || account.username !== job.expectedUsername || account.automateTool !== 'mobile-mcp') throw new WorkspaceConflictError('Pemetaan target berubah')
    const observed = input.observedUsername?.trim()
    if (input.outcome === 'observed' && (!observed || observed.length > 100)) throw new WorkspaceConflictError('Identitas belum terbaca')
    const status = input.outcome === 'needs_action' ? 'needs_action' : normalize(observed!) === normalize(job.expectedUsername) ? 'matched' : 'mismatch'
    await tx.update(workspaceDeviceJobs).set({ status, observedUsername: observed ?? null, resultHash, finishedAt: new Date(now).toISOString() }).where(eq(workspaceDeviceJobs.id, job.id))
    await tx.update(workspaceDevices).set({ activeJobId: null, leaseExpiresAt: null }).where(and(eq(workspaceDevices.id, job.deviceId), eq(workspaceDevices.workspaceId, scope.workspaceId)))
    // Observation never marks the provider connected or grants publishing rights.
    return { status }
  })
}
