import 'server-only'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { workspaceBridges, workspaceDevices, workspaceDeviceJobs } from '@/db/schema'
import { requireWorkspacePermission } from './access'
import type { VerifiedWorkspacePrincipal } from './context'
import type { VerifiedBridgeScope } from './device-jobs'
import { WorkspaceConflictError, WorkspaceInputError } from './errors'
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const equal = (left: string | null, right: string) => !!left && left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right))

export async function createWorkspaceBridge(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, name: string) {
  const clean = name.trim()
  if (!clean || clean.length > 100) throw new WorkspaceInputError('Nama bridge wajib diisi, maksimal 100 karakter')
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', 'manage')
    const id = nanoid(), hostId = nanoid(), code = `wpair_${randomBytes(24).toString('base64url')}`, expiresAt = new Date(Date.now() + 600_000).toISOString()
    await tx.insert(workspaceBridges).values({ id, workspaceId, name: clean, hostId, pairingHash: hash(code), pairingExpiresAt: expiresAt })
    return { id, hostId, code, expiresAt }
  })
}

/**
 * A PC that asked for access from its own app (ADR-0100). The app already holds the pairing code,
 * so only its hash is stored and nothing secret passes through the browser.
 */
export async function approveWorkspaceBridgeLink(
  db: DbConnection,
  principal: VerifiedWorkspacePrincipal,
  workspaceId: string,
  link: { bridgeId: string; proof: string; name: string },
) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', 'manage')
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${link.bridgeId}`}))`)
    const [existing] = await tx.select({ workspaceId: workspaceBridges.workspaceId, pairingHash: workspaceBridges.pairingHash, credentialHash: workspaceBridges.credentialHash }).from(workspaceBridges).where(eq(workspaceBridges.id, link.bridgeId))
    // Approving again (a second click, a reload once it is connected) changes nothing; an ID that
    // was revoked, or that somebody else asked for, stays closed.
    if (existing) {
      if (existing.workspaceId === workspaceId && (existing.credentialHash || equal(existing.pairingHash, link.proof))) return
      throw new WorkspaceConflictError('Permintaan ini sudah dipakai. Buka ulang aplikasinya di PC.')
    }
    await tx.insert(workspaceBridges).values({ id: link.bridgeId, workspaceId, name: link.name, hostId: nanoid(), pairingHash: link.proof, pairingExpiresAt: new Date(Date.now() + 600_000).toISOString() })
  })
}

/** Bootstrap requires a separately authorized machine DB role; there is no public route yet. */
export async function redeemWorkspaceBridgePairing(db: DbConnection, bridgeId: string, code: string, now = Date.now()) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${bridgeId}`}))`)
    const [bridge] = await tx.select().from(workspaceBridges).where(eq(workspaceBridges.id, bridgeId))
    if (!bridge || bridge.revokedAt || bridge.credentialHash || !bridge.pairingExpiresAt || Date.parse(bridge.pairingExpiresAt) <= now || !equal(bridge.pairingHash, hash(code))) throw new WorkspaceConflictError('Kode pairing tidak valid atau kedaluwarsa')
    const token = `wbridge_${bridge.id}_${randomBytes(32).toString('base64url')}`
    await tx.update(workspaceBridges).set({ credentialHash: hash(token), pairingHash: null, pairingExpiresAt: null, lastSeenAt: new Date(now).toISOString() }).where(eq(workspaceBridges.id, bridge.id))
    return { token, bridgeId: bridge.id, workspaceId: bridge.workspaceId, generation: bridge.generation }
  })
}

/** Server-side credential lookup only. Caller never supplies the resulting workspace context. */
export async function verifyWorkspaceBridgeCredential(db: DbConnection, token: string): Promise<VerifiedBridgeScope | null> {
  const parsed = /^wbridge_([A-Za-z0-9_-]{21})_([A-Za-z0-9_-]{43})$/.exec(token)
  if (!parsed) return null
  const [bridge] = await db.select({ id: workspaceBridges.id, workspaceId: workspaceBridges.workspaceId, generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt, credentialHash: workspaceBridges.credentialHash }).from(workspaceBridges).where(eq(workspaceBridges.id, parsed[1]))
  if (!bridge || bridge.revokedAt || !equal(bridge.credentialHash, hash(token))) return null
  return { bridgeId: bridge.id, workspaceId: bridge.workspaceId, generation: bridge.generation }
}

export async function revokeWorkspaceBridge(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, bridgeId: string) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', 'manage')
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${bridgeId}`}))`)
    const [bridge] = await tx.select().from(workspaceBridges).where(and(eq(workspaceBridges.id, bridgeId), eq(workspaceBridges.workspaceId, workspaceId)))
    if (!bridge) throw new WorkspaceConflictError('Bridge tidak ditemukan')
    const devices = await tx.select({ id: workspaceDevices.id }).from(workspaceDevices).where(and(eq(workspaceDevices.workspaceId, workspaceId), eq(workspaceDevices.bridgeId, bridgeId)))
    for (const device of devices.sort((a, b) => a.id.localeCompare(b.id))) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`device:${workspaceId}:${device.id}`}))`)
      await tx.update(workspaceDevices).set({ state: 'offline', fence: sql`${workspaceDevices.fence} + 1` }).where(eq(workspaceDevices.id, device.id))
      await tx.update(workspaceDeviceJobs).set({ status: 'unknown' }).where(and(eq(workspaceDeviceJobs.workspaceId, workspaceId), eq(workspaceDeviceJobs.deviceId, device.id), eq(workspaceDeviceJobs.status, 'running')))
      await tx.update(workspaceDeviceJobs).set({ status: 'cancelled' }).where(and(eq(workspaceDeviceJobs.workspaceId, workspaceId), eq(workspaceDeviceJobs.deviceId, device.id), eq(workspaceDeviceJobs.status, 'queued')))
    }
    await tx.update(workspaceBridges).set({ revokedAt: new Date().toISOString(), credentialHash: null, pairingHash: null, pairingExpiresAt: null, generation: bridge.generation + 1 }).where(eq(workspaceBridges.id, bridge.id))
  })
}
