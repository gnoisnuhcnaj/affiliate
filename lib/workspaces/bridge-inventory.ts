import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { accounts, workspaceBridges, workspaceDeviceBindings, workspaceDeviceJobs, workspaceDevices } from '@/db/schema'
import { requireWorkspacePermission } from './access'
import type { VerifiedWorkspacePrincipal } from './context'
import type { VerifiedBridgeScope } from './device-jobs'
import { isMobileMcpPlatform } from '@/lib/device-slot-types'
import { WorkspaceConflictError, WorkspaceInputError } from './errors'
const inputSchema = z.array(z.object({ serial: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/), name: z.string().trim().min(1).max(100), state: z.enum(['device', 'offline', 'unauthorized']) }).strict()).max(32)

/** Inventory is an authenticated host report, not cryptographic hardware attestation. */
export async function reportWorkspaceBridgeDevices(db: DbConnection, scope: VerifiedBridgeScope, value: unknown, now = Date.now()) {
  const parsed = inputSchema.safeParse(value)
  if (!parsed.success || new Set(parsed.data.map(item => item.serial)).size !== parsed.data.length) throw new WorkspaceInputError('Inventory device tidak valid')
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    // Same bridge lock used by revocation; no inventory can resurrect a revoked generation.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)
    const [bridge] = await tx.select({ id: workspaceBridges.id, generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt }).from(workspaceBridges).where(and(eq(workspaceBridges.id, scope.bridgeId), eq(workspaceBridges.workspaceId, scope.workspaceId)))
    if (!bridge || bridge.revokedAt || bridge.generation !== scope.generation) throw new WorkspaceConflictError('Bridge generation tidak berlaku')
    const existing = await tx.select().from(workspaceDevices).where(and(eq(workspaceDevices.workspaceId, scope.workspaceId), eq(workspaceDevices.bridgeId, scope.bridgeId)))
    if (existing.length + parsed.data.filter(item => !existing.some(device => device.serial === item.serial)).length > 32) throw new WorkspaceConflictError('Batas device bridge tercapai; device lama tidak dihapus otomatis')
    for (const device of existing.sort((a, b) => a.id.localeCompare(b.id))) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`device:${scope.workspaceId}:${device.id}`}))`)
      const report = parsed.data.find(item => item.serial === device.serial)
      await tx.update(workspaceDevices).set({ state: report?.state ?? 'offline', lastSeenAt: report ? new Date(now).toISOString() : device.lastSeenAt }).where(and(eq(workspaceDevices.id, device.id), eq(workspaceDevices.workspaceId, scope.workspaceId)))
    }
    for (const report of parsed.data.filter(item => !existing.some(device => device.serial === item.serial))) {
      // Keep the INSERT column list explicit so inventory cannot write fence or job fields.
      await tx.execute(sql`insert into public.workspace_devices (id, workspace_id, bridge_id, serial, name, state, last_seen_at)
        values (${nanoid()}, ${scope.workspaceId}, ${scope.bridgeId}, ${report.serial}, ${report.name}, ${report.state}, ${new Date(now).toISOString()})`)
    }
    await tx.update(workspaceBridges).set({ lastSeenAt: new Date(now).toISOString() }).where(and(eq(workspaceBridges.id, bridge.id), eq(workspaceBridges.workspaceId, scope.workspaceId)))
    return { ok: true }
  })
}

/** Account ownership and device are bound transactionally; does not verify platform login. */
export async function bindWorkspaceAccountDevice(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, accountId: string, deviceId: string) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', 'manage')
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`device-account:${workspaceId}:${accountId}`}))`)
    const [account] = await tx.select({ id: accounts.id, platform: accounts.platform, status: accounts.status, archivedAt: accounts.archivedAt, provider: accounts.automateTool }).from(accounts).where(and(eq(accounts.id, accountId), eq(accounts.workspaceId, workspaceId)))
    const [target] = await tx.select({ device: workspaceDevices, bridge: workspaceBridges }).from(workspaceDevices).innerJoin(workspaceBridges, and(eq(workspaceBridges.id, workspaceDevices.bridgeId), eq(workspaceBridges.workspaceId, workspaceId))).where(and(eq(workspaceDevices.id, deviceId), eq(workspaceDevices.workspaceId, workspaceId)))
    if (!account || account.archivedAt || account.status !== 'active' || !isMobileMcpPlatform(account.platform) || account.provider !== 'mobile-mcp' || !target || target.bridge.revokedAt) throw new WorkspaceConflictError('Akun/device tidak cocok dengan workspace atau belum siap')
    const active = await tx.select({ id: workspaceDeviceJobs.id }).from(workspaceDeviceJobs).where(and(eq(workspaceDeviceJobs.workspaceId, workspaceId), eq(workspaceDeviceJobs.accountId, accountId), inArray(workspaceDeviceJobs.status, ['queued', 'running', 'unknown'])))
    if (active.length) throw new WorkspaceConflictError('Pemeriksaan akun masih berjalan atau belum pasti')
    const [existing] = await tx.select().from(workspaceDeviceBindings).where(and(eq(workspaceDeviceBindings.workspaceId, workspaceId), eq(workspaceDeviceBindings.accountId, accountId)))
    if (existing?.deviceId === deviceId) return { revision: existing.revision }
    const revision = (existing?.revision ?? 0) + 1
    await tx.insert(workspaceDeviceBindings).values({ workspaceId, accountId, deviceId, revision }).onConflictDoUpdate({ target: [workspaceDeviceBindings.workspaceId, workspaceDeviceBindings.accountId], set: { deviceId, revision } })
    return { revision }
  })
}
