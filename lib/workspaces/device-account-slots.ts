import 'server-only'
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  workspaceBridges,
  workspaceDeviceAccountSlots,
  workspaceDeviceBindings,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { normalizeUsername } from '@/lib/auto-schedule'
import {
  MAX_ACCOUNTS_PER_DEVICE,
  type AccountDeviceSlotSummary,
  type AccountIdentityDeviceView,
  type DeviceAccountSlotView,
  type DeviceHealthTelemetryView,
  type WorkspaceDeviceAccountSlotsResponse,
} from '@/lib/device-slot-types'
import { WorkspaceConflictError, WorkspaceInputError } from './errors'

export { MAX_ACCOUNTS_PER_DEVICE }
export type {
  AccountDeviceSlotSummary,
  AccountIdentityDeviceView,
  DeviceAccountSlotView,
  WorkspaceDeviceAccountSlotsResponse,
}

interface ActiveAccountGroup {
  identityUsername: string
  platforms: string[]
  accountIds: string[]
  workspaceScopedIds: string[]
}

function normalizeSlotNumber(slotNumber: unknown): 1 | 2 | undefined {
  if (slotNumber === undefined) return undefined
  if (slotNumber === 1 || slotNumber === 2) return slotNumber
  throw new WorkspaceInputError('Nomor slot harus 1 atau 2')
}

async function listActiveAccountGroups(
  db: DbConnection,
  workspaceId: string,
): Promise<Map<string, ActiveAccountGroup>> {
  const rows = await db
    .select({
      id: accounts.id,
      workspaceId: accounts.workspaceId,
      platform: accounts.platform,
      username: accounts.username,
    })
    .from(accounts)
    .where(
      and(
        isNull(accounts.archivedAt),
        eq(accounts.status, 'active'),
        or(isNull(accounts.workspaceId), eq(accounts.workspaceId, workspaceId)),
      ),
    )

  const groups = new Map<string, ActiveAccountGroup>()
  for (const row of rows) {
    const key = normalizeUsername(row.username)
    if (!key) continue
    let group = groups.get(key)
    if (!group) {
      group = {
        identityUsername: key,
        platforms: [],
        accountIds: [],
        workspaceScopedIds: [],
      }
      groups.set(key, group)
    }
    group.accountIds.push(row.id)
    if (row.workspaceId === workspaceId) {
      group.workspaceScopedIds.push(row.id)
    }
    const platform = row.platform.trim().toLowerCase()
    if (platform && !group.platforms.includes(platform)) {
      group.platforms.push(platform)
    }
  }

  for (const group of groups.values()) {
    group.platforms.sort((a, b) => a.localeCompare(b))
    group.accountIds.sort((a, b) => a.localeCompare(b))
  }

  return groups
}

/**
 * Lists all Akun Konten identities alongside their bound mobile device slots
 * for the given workspace. One identity (e.g. `sliceoflivou` across TikTok,
 * Instagram, Facebook, Shopee) counts as one slot on a device.
 */
export async function listWorkspaceDeviceAccountSlots(
  db: DbConnection,
  workspaceId: string,
): Promise<WorkspaceDeviceAccountSlotsResponse> {
  const [groups, slotRows, deviceHealthRows] = await Promise.all([
    listActiveAccountGroups(db, workspaceId),
    db
      .select({
        deviceId: workspaceDeviceAccountSlots.deviceId,
        identityUsername: workspaceDeviceAccountSlots.identityUsername,
        slotNumber: workspaceDeviceAccountSlots.slotNumber,
        createdAt: workspaceDeviceAccountSlots.createdAt,
        updatedAt: workspaceDeviceAccountSlots.updatedAt,
        deviceName: workspaceDevices.name,
        deviceState: workspaceDevices.state,
        deviceLastSeenAt: workspaceDevices.lastSeenAt,
        bridgeId: workspaceBridges.id,
        bridgeName: workspaceBridges.name,
        bridgeRevokedAt: workspaceBridges.revokedAt,
      })
      .from(workspaceDeviceAccountSlots)
      .innerJoin(
        workspaceDevices,
        and(
          eq(workspaceDevices.id, workspaceDeviceAccountSlots.deviceId),
          eq(workspaceDevices.workspaceId, workspaceDeviceAccountSlots.workspaceId),
        ),
      )
      .innerJoin(
        workspaceBridges,
        and(
          eq(workspaceBridges.id, workspaceDevices.bridgeId),
          eq(workspaceBridges.workspaceId, workspaceDevices.workspaceId),
        ),
      )
      .where(eq(workspaceDeviceAccountSlots.workspaceId, workspaceId))
      .orderBy(asc(workspaceDeviceAccountSlots.slotNumber), asc(workspaceDeviceAccountSlots.identityUsername)),
    db
      .select({
        deviceId: workspaceDevices.id,
        batteryPercent: workspaceDevices.batteryPercent,
        freeStorageMb: workspaceDevices.freeStorageMb,
        screenLocked: workspaceDevices.screenLocked,
        telemetryUpdatedAt: workspaceDevices.telemetryUpdatedAt,
      })
      .from(workspaceDevices)
      .where(eq(workspaceDevices.workspaceId, workspaceId)),
  ])

  const deviceHealthByDevice: Record<string, DeviceHealthTelemetryView> = {}
  for (const row of deviceHealthRows) {
    deviceHealthByDevice[row.deviceId] = {
      deviceId: row.deviceId,
      batteryPercent: row.batteryPercent,
      freeStorageMb: row.freeStorageMb,
      screenLocked: row.screenLocked,
      telemetryUpdatedAt: row.telemetryUpdatedAt,
    }
  }

  const slotsByDevice: Record<string, DeviceAccountSlotView[]> = {}
  const slotByIdentity = new Map<string, DeviceAccountSlotView>()

  for (const row of slotRows) {
    const group = groups.get(row.identityUsername)
    const slotNum: 1 | 2 = row.slotNumber === 2 ? 2 : 1
    const view: DeviceAccountSlotView = {
      deviceId: row.deviceId,
      deviceName: row.deviceName,
      deviceState: row.deviceState,
      deviceLastSeenAt: row.deviceLastSeenAt,
      bridgeId: row.bridgeId,
      bridgeName: row.bridgeName,
      bridgeRevoked: Boolean(row.bridgeRevokedAt),
      identityUsername: row.identityUsername,
      slotNumber: slotNum,
      platforms: group?.platforms ?? [],
      accountIds: group?.accountIds ?? [],
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }
    if (!slotsByDevice[row.deviceId]) {
      slotsByDevice[row.deviceId] = []
    }
    slotsByDevice[row.deviceId].push(view)
    slotByIdentity.set(row.identityUsername, view)
  }

  const identities: AccountIdentityDeviceView[] = [...groups.values()]
    .sort((a, b) => a.identityUsername.localeCompare(b.identityUsername))
    .map((group) => {
      const bound = slotByIdentity.get(group.identityUsername)
      return {
        identityUsername: group.identityUsername,
        platforms: group.platforms,
        accountIds: group.accountIds,
        deviceId: bound?.deviceId ?? null,
        deviceName: bound?.deviceName ?? null,
        deviceState: bound?.deviceState ?? null,
        deviceLastSeenAt: bound?.deviceLastSeenAt ?? null,
        bridgeName: bound?.bridgeName ?? null,
        bridgeRevoked: bound?.bridgeRevoked ?? false,
        slotNumber: bound?.slotNumber ?? null,
      }
    })

  return {
    maxSlotsPerDevice: MAX_ACCOUNTS_PER_DEVICE,
    slotsByDevice,
    identities,
    deviceHealthByDevice,
  }
}

/**
 * Binds one Akun Konten identity (`identityUsername`) to a mobile device,
 * enforcing a hard cap of MAX_ACCOUNTS_PER_DEVICE (2) identities per device.
 */
export async function assignAccountIdentityToDevice(
  db: DbConnection,
  workspaceId: string,
  input: { deviceId: string; identityUsername: string; slotNumber?: 1 | 2 },
): Promise<{
  ok: true
  deviceId: string
  identityUsername: string
  slotNumber: 1 | 2
  changed: boolean
}> {
  const deviceId = input.deviceId.trim()
  if (!deviceId) throw new WorkspaceInputError('Perangkat HP wajib dipilih')
  const identityUsername = normalizeUsername(input.identityUsername)
  if (!identityUsername) throw new WorkspaceInputError('Username akun wajib diisi')
  const requestedSlot = normalizeSlotNumber(input.slotNumber)

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    // Acquire deterministic advisory locks in sorted key order to prevent races and deadlocks.
    const lockKeys = [
      `device-slots:${workspaceId}:${deviceId}`,
      `identity-slot:${workspaceId}:${identityUsername}`,
    ].sort((a, b) => a.localeCompare(b))
    for (const key of lockKeys) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`)
    }

    const [target] = await tx
      .select({
        deviceId: workspaceDevices.id,
        deviceName: workspaceDevices.name,
        revokedAt: workspaceBridges.revokedAt,
      })
      .from(workspaceDevices)
      .innerJoin(
        workspaceBridges,
        and(
          eq(workspaceBridges.id, workspaceDevices.bridgeId),
          eq(workspaceBridges.workspaceId, workspaceDevices.workspaceId),
        ),
      )
      .where(and(eq(workspaceDevices.id, deviceId), eq(workspaceDevices.workspaceId, workspaceId)))
      .limit(1)

    if (!target || target.revokedAt) {
      throw new WorkspaceConflictError('Perangkat tidak ditemukan atau koneksi PC sudah dicabut')
    }

    const groups = await listActiveAccountGroups(tx, workspaceId)
    const group = groups.get(identityUsername)
    if (!group || group.accountIds.length === 0) {
      throw new WorkspaceConflictError('Akun tidak ditemukan atau sudah diarsipkan')
    }

    const [existing] = await tx
      .select()
      .from(workspaceDeviceAccountSlots)
      .where(
        and(
          eq(workspaceDeviceAccountSlots.workspaceId, workspaceId),
          eq(workspaceDeviceAccountSlots.identityUsername, identityUsername),
        ),
      )
      .limit(1)

    const now = new Date().toISOString()

    if (existing) {
      const currentSlot: 1 | 2 = existing.slotNumber === 2 ? 2 : 1
      if (existing.deviceId !== deviceId) {
        const [otherDevice] = await tx
          .select({ name: workspaceDevices.name })
          .from(workspaceDevices)
          .where(
            and(
              eq(workspaceDevices.id, existing.deviceId),
              eq(workspaceDevices.workspaceId, workspaceId),
            ),
          )
          .limit(1)
        const otherName = otherDevice?.name ?? existing.deviceId
        throw new WorkspaceConflictError(
          `Akun @${identityUsername} sudah terpasang di ${otherName} (Slot ${currentSlot}/2). Lepas dulu sebelum memindahkan.`,
        )
      }

      if (requestedSlot === undefined || requestedSlot === currentSlot) {
        return {
          ok: true as const,
          deviceId,
          identityUsername,
          slotNumber: currentSlot,
          changed: false,
        }
      }

      const [occupant] = await tx
        .select({ identityUsername: workspaceDeviceAccountSlots.identityUsername })
        .from(workspaceDeviceAccountSlots)
        .where(
          and(
            eq(workspaceDeviceAccountSlots.workspaceId, workspaceId),
            eq(workspaceDeviceAccountSlots.deviceId, deviceId),
            eq(workspaceDeviceAccountSlots.slotNumber, requestedSlot),
          ),
        )
        .limit(1)

      if (occupant) {
        throw new WorkspaceConflictError(
          `Slot ${requestedSlot} sudah terisi akun @${occupant.identityUsername}`,
        )
      }

      await tx
        .update(workspaceDeviceAccountSlots)
        .set({ slotNumber: requestedSlot, updatedAt: now })
        .where(
          and(
            eq(workspaceDeviceAccountSlots.workspaceId, workspaceId),
            eq(workspaceDeviceAccountSlots.identityUsername, identityUsername),
          ),
        )

      return {
        ok: true as const,
        deviceId,
        identityUsername,
        slotNumber: requestedSlot,
        changed: true,
      }
    }

    const slotsOnDevice = await tx
      .select({
        identityUsername: workspaceDeviceAccountSlots.identityUsername,
        slotNumber: workspaceDeviceAccountSlots.slotNumber,
      })
      .from(workspaceDeviceAccountSlots)
      .where(
        and(
          eq(workspaceDeviceAccountSlots.workspaceId, workspaceId),
          eq(workspaceDeviceAccountSlots.deviceId, deviceId),
        ),
      )

    if (slotsOnDevice.length >= MAX_ACCOUNTS_PER_DEVICE) {
      throw new WorkspaceConflictError(
        'Batas maksimal 2 akun per HP sudah tercapai pada perangkat ini',
      )
    }

    const usedNumbers = new Set(slotsOnDevice.map((item) => item.slotNumber))
    let slotNumber: 1 | 2
    if (requestedSlot !== undefined) {
      if (usedNumbers.has(requestedSlot)) {
        throw new WorkspaceConflictError('Slot tersebut sudah terisi akun lain')
      }
      slotNumber = requestedSlot
    } else {
      slotNumber = usedNumbers.has(1) ? 2 : 1
    }

    await tx.insert(workspaceDeviceAccountSlots).values({
      workspaceId,
      deviceId,
      identityUsername,
      slotNumber,
      createdAt: now,
      updatedAt: now,
    })

    // Keep workspaceDeviceBindings aligned for any accounts rows already scoped to this workspace.
    for (const accountId of group.workspaceScopedIds) {
      const [binding] = await tx
        .select()
        .from(workspaceDeviceBindings)
        .where(
          and(
            eq(workspaceDeviceBindings.workspaceId, workspaceId),
            eq(workspaceDeviceBindings.accountId, accountId),
          ),
        )
        .limit(1)
      if (!binding || binding.deviceId !== deviceId) {
        const revision = (binding?.revision ?? 0) + 1
        await tx
          .insert(workspaceDeviceBindings)
          .values({ workspaceId, accountId, deviceId, revision })
          .onConflictDoUpdate({
            target: [workspaceDeviceBindings.workspaceId, workspaceDeviceBindings.accountId],
            set: { deviceId, revision },
          })
      }
    }

    return {
      ok: true as const,
      deviceId,
      identityUsername,
      slotNumber,
      changed: true,
    }
  })
}

export async function unassignAccountIdentityFromDevice(
  db: DbConnection,
  workspaceId: string,
  rawIdentityUsername: string,
): Promise<{
  ok: true
  removed: boolean
  deviceId?: string
  slotNumber?: 1 | 2
}> {
  const identityUsername = normalizeUsername(rawIdentityUsername)
  if (!identityUsername) throw new WorkspaceInputError('Username akun wajib diisi')

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`identity-slot:${workspaceId}:${identityUsername}`}))`,
    )

    const [existing] = await tx
      .select()
      .from(workspaceDeviceAccountSlots)
      .where(
        and(
          eq(workspaceDeviceAccountSlots.workspaceId, workspaceId),
          eq(workspaceDeviceAccountSlots.identityUsername, identityUsername),
        ),
      )
      .limit(1)

    if (!existing) {
      return { ok: true as const, removed: false }
    }

    await tx
      .delete(workspaceDeviceAccountSlots)
      .where(
        and(
          eq(workspaceDeviceAccountSlots.workspaceId, workspaceId),
          eq(workspaceDeviceAccountSlots.identityUsername, identityUsername),
        ),
      )

    const slotNumber: 1 | 2 = existing.slotNumber === 2 ? 2 : 1
    return {
      ok: true as const,
      removed: true,
      deviceId: existing.deviceId,
      slotNumber,
    }
  })
}

async function resolveSlotWorkspaceId(
  db: DbConnection,
  explicitWorkspaceId?: string,
): Promise<string | null> {
  const trimmed = explicitWorkspaceId?.trim() || process.env.INTERNAL_INVENTORY_WORKSPACE_ID?.trim()
  if (trimmed) return trimmed

  const activeWorkspaces = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.active, true))
    .limit(2)

  return activeWorkspaces.length === 1 ? activeWorkspaces[0].id : null
}

/**
 * Returns a lookup map keyed by normalized Akun Konten identity (`normalizeUsername`)
 * so `/api/accounts` and `/content` can show which physical HP each account uses.
 */
export async function getAccountDeviceSlotMap(
  db: DbConnection,
  workspaceId?: string,
): Promise<Map<string, AccountDeviceSlotSummary>> {
  const resolvedWorkspaceId = await resolveSlotWorkspaceId(db, workspaceId)
  const result = new Map<string, AccountDeviceSlotSummary>()
  if (!resolvedWorkspaceId) return result

  const rows = await db
    .select({
      identityUsername: workspaceDeviceAccountSlots.identityUsername,
      slotNumber: workspaceDeviceAccountSlots.slotNumber,
      deviceId: workspaceDevices.id,
      deviceName: workspaceDevices.name,
      deviceState: workspaceDevices.state,
      deviceLastSeenAt: workspaceDevices.lastSeenAt,
      bridgeId: workspaceBridges.id,
      bridgeName: workspaceBridges.name,
    })
    .from(workspaceDeviceAccountSlots)
    .innerJoin(
      workspaceDevices,
      and(
        eq(workspaceDevices.id, workspaceDeviceAccountSlots.deviceId),
        eq(workspaceDevices.workspaceId, workspaceDeviceAccountSlots.workspaceId),
      ),
    )
    .innerJoin(
      workspaceBridges,
      and(
        eq(workspaceBridges.id, workspaceDevices.bridgeId),
        eq(workspaceBridges.workspaceId, workspaceDevices.workspaceId),
      ),
    )
    .where(
      and(
        eq(workspaceDeviceAccountSlots.workspaceId, resolvedWorkspaceId),
        isNull(workspaceBridges.revokedAt),
      ),
    )

  for (const row of rows) {
    result.set(row.identityUsername, {
      deviceId: row.deviceId,
      deviceName: row.deviceName,
      deviceState: row.deviceState,
      deviceLastSeenAt: row.deviceLastSeenAt,
      bridgeId: row.bridgeId,
      bridgeName: row.bridgeName,
      slotNumber: row.slotNumber === 2 ? 2 : 1,
    })
  }

  return result
}
