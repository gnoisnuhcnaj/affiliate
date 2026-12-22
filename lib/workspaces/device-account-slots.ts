import 'server-only'
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  devicePlatformAccountSlots,
  devicePlatformStates,
  workspaceBridges,
  workspaceDeviceAccountSlots,
  workspaceDeviceBindings,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { normalizeUsername } from '@/lib/auto-schedule'
import {
  MAX_ACCOUNTS_PER_DEVICE,
  MOBILE_MCP_PLATFORMS,
  doesDetectedHandleMatchAccount,
  isMobileMcpPlatform,
  lookupDeviceSlot,
  normalizeDevicePlatformLoginState,
  normalizeDevicePlatformSessionStatus,
  type AccountDeviceSlotSummary,
  type AccountIdentityDeviceView,
  type AssignablePlatformAccountView,
  type DeviceAccountSlotView,
  type DeviceCheckMetaView,
  type DeviceHealthTelemetryView,
  type DevicePlatformAccountSlotView,
  type DevicePlatformSessionStatus,
  type DevicePlatformStateView,
  type MobileMcpPlatform,
  type WorkspaceDeviceAccountSlotsResponse,
} from '@/lib/device-slot-types'
import { WorkspaceConflictError, WorkspaceInputError } from './errors'

export { MAX_ACCOUNTS_PER_DEVICE, doesDetectedHandleMatchAccount, lookupDeviceSlot }
export type {
  AccountDeviceSlotSummary,
  AccountIdentityDeviceView,
  AssignablePlatformAccountView,
  DeviceAccountSlotView,
  DeviceCheckMetaView,
  DevicePlatformAccountSlotView,
  DevicePlatformStateView,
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

/**
 * Legacy `accounts.workspace_id IS NULL` rows may only be adopted in
 * single-workspace internal inventory mode — never across multi-tenant
 * workspaces (preserving `db/schema.ts:134` tenant isolation).
 */
async function canAdoptUnassignedLegacyAccounts(
  db: DbConnection,
  workspaceId: string,
): Promise<boolean> {
  const configuredInventoryWorkspace = process.env.INTERNAL_INVENTORY_WORKSPACE_ID?.trim()
  if (configuredInventoryWorkspace) {
    return workspaceId === configuredInventoryWorkspace
  }
  const activeWorkspaces = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.active, true))
    .limit(2)
  return activeWorkspaces.length === 1 && activeWorkspaces[0].id === workspaceId
}

function accountWorkspaceScope(workspaceId: string, allowUnassignedLegacy: boolean) {
  return allowUnassignedLegacy
    ? or(isNull(accounts.workspaceId), eq(accounts.workspaceId, workspaceId))
    : eq(accounts.workspaceId, workspaceId)
}

async function listActiveAccountGroups(
  db: DbConnection,
  workspaceId: string,
  allowUnassignedLegacy?: boolean,
): Promise<Map<string, ActiveAccountGroup>> {
  const allowLegacy =
    allowUnassignedLegacy ?? (await canAdoptUnassignedLegacyAccounts(db, workspaceId))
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
        accountWorkspaceScope(workspaceId, allowLegacy),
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
 * Evaluates initial `sessionStatus` for a newly assigned account slot against
 * the latest inspected `device_platform_states` snapshot on that device.
 */
function deriveSessionFromPlatformState(
  state:
    | {
        loginState: string
        activeHandle: string | null
        statusMessage: string | null
        checkedAt: string | null
      }
    | undefined,
  account: { username: string; persona: string | null },
  slotNumber: 1 | 2,
): {
  sessionStatus: DevicePlatformSessionStatus
  detectedHandle: string | null
  statusMessage: string | null
  verifiedAt: string | null
} {
  if (!state || !state.checkedAt) {
    return {
      sessionStatus: 'unchecked',
      detectedHandle: null,
      statusMessage: null,
      verifiedAt: null,
    }
  }

  const loginState = normalizeDevicePlatformLoginState(state.loginState)
  if (loginState === 'app_missing') {
    return {
      sessionStatus: 'app_missing',
      detectedHandle: null,
      statusMessage: state.statusMessage ?? 'Aplikasi belum terpasang di HP',
      verifiedAt: null,
    }
  }
  if (loginState === 'logged_out') {
    return {
      sessionStatus: 'logged_out',
      detectedHandle: null,
      statusMessage: state.statusMessage ?? 'Aplikasi belum login di HP',
      verifiedAt: null,
    }
  }
  if (loginState === 'logged_in') {
    if (state.activeHandle && doesDetectedHandleMatchAccount(state.activeHandle, account)) {
      return {
        sessionStatus: 'verified',
        detectedHandle: state.activeHandle,
        statusMessage: 'Cocok dengan sesi aktif di HP',
        verifiedAt: state.checkedAt,
      }
    }
    if (state.activeHandle && slotNumber === 1) {
      return {
        sessionStatus: 'mismatch',
        detectedHandle: state.activeHandle,
        statusMessage: `Akun aktif di HP adalah ${state.activeHandle}`,
        verifiedAt: null,
      }
    }
    return {
      sessionStatus: 'unchecked',
      detectedHandle: state.activeHandle,
      statusMessage: state.activeHandle
        ? `Akun aktif saat cek terakhir: ${state.activeHandle}`
        : state.statusMessage,
      verifiedAt: null,
    }
  }
  if (loginState === 'check_failed') {
    return {
      sessionStatus: 'error',
      detectedHandle: state.activeHandle,
      statusMessage: state.statusMessage ?? 'Pengecekan sesi gagal',
      verifiedAt: null,
    }
  }
  return {
    sessionStatus: 'unchecked',
    detectedHandle: state.activeHandle,
    statusMessage: state.statusMessage,
    verifiedAt: null,
  }
}

/**
 * Lists all Akun Konten identities alongside legacy device slots, per-platform
 * device account bindings, live platform login states, and device health metadata.
 */
export async function listWorkspaceDeviceAccountSlots(
  db: DbConnection,
  workspaceId: string,
): Promise<WorkspaceDeviceAccountSlotsResponse> {
  const allowLegacy = await canAdoptUnassignedLegacyAccounts(db, workspaceId)
  const [
    groups,
    slotRows,
    deviceHealthRows,
    platformStateRows,
    platformSlotRows,
    activeMobileAccounts,
  ] = await Promise.all([
    listActiveAccountGroups(db, workspaceId, allowLegacy),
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
        accountsCheckQueuedAt: workspaceDevices.accountsCheckQueuedAt,
        accountsCheckedAt: workspaceDevices.accountsCheckedAt,
      })
      .from(workspaceDevices)
      .where(eq(workspaceDevices.workspaceId, workspaceId)),
    db
      .select()
      .from(devicePlatformStates)
      .where(eq(devicePlatformStates.workspaceId, workspaceId))
      .orderBy(asc(devicePlatformStates.deviceId), asc(devicePlatformStates.platform)),
    db
      .select({
        deviceId: devicePlatformAccountSlots.deviceId,
        platform: devicePlatformAccountSlots.platform,
        slotNumber: devicePlatformAccountSlots.slotNumber,
        accountId: devicePlatformAccountSlots.accountId,
        sessionStatus: devicePlatformAccountSlots.sessionStatus,
        detectedHandle: devicePlatformAccountSlots.detectedHandle,
        statusMessage: devicePlatformAccountSlots.statusMessage,
        verifiedAt: devicePlatformAccountSlots.verifiedAt,
        createdAt: devicePlatformAccountSlots.createdAt,
        updatedAt: devicePlatformAccountSlots.updatedAt,
        accountUsername: accounts.username,
        accountPersona: accounts.persona,
        accountArchivedAt: accounts.archivedAt,
        deviceName: workspaceDevices.name,
        deviceState: workspaceDevices.state,
        deviceLastSeenAt: workspaceDevices.lastSeenAt,
        bridgeId: workspaceBridges.id,
        bridgeName: workspaceBridges.name,
        bridgeRevokedAt: workspaceBridges.revokedAt,
      })
      .from(devicePlatformAccountSlots)
      .innerJoin(accounts, eq(accounts.id, devicePlatformAccountSlots.accountId))
      .innerJoin(
        workspaceDevices,
        and(
          eq(workspaceDevices.id, devicePlatformAccountSlots.deviceId),
          eq(workspaceDevices.workspaceId, devicePlatformAccountSlots.workspaceId),
        ),
      )
      .innerJoin(
        workspaceBridges,
        and(
          eq(workspaceBridges.id, workspaceDevices.bridgeId),
          eq(workspaceBridges.workspaceId, workspaceDevices.workspaceId),
        ),
      )
      .where(eq(devicePlatformAccountSlots.workspaceId, workspaceId))
      .orderBy(
        asc(devicePlatformAccountSlots.platform),
        asc(devicePlatformAccountSlots.slotNumber),
        asc(accounts.username),
      ),
    db
      .select({
        id: accounts.id,
        platform: accounts.platform,
        username: accounts.username,
        persona: accounts.persona,
      })
      .from(accounts)
      .where(
        and(
          isNull(accounts.archivedAt),
          eq(accounts.status, 'active'),
          accountWorkspaceScope(workspaceId, allowLegacy),
        ),
      )
      .orderBy(asc(accounts.platform), asc(accounts.username)),
  ])

  const deviceHealthByDevice: Record<string, DeviceHealthTelemetryView> = {}
  const deviceCheckMetaByDevice: Record<string, DeviceCheckMetaView> = {}
  for (const row of deviceHealthRows) {
    deviceHealthByDevice[row.deviceId] = {
      deviceId: row.deviceId,
      batteryPercent: row.batteryPercent,
      freeStorageMb: row.freeStorageMb,
      screenLocked: row.screenLocked,
      telemetryUpdatedAt: row.telemetryUpdatedAt,
    }
    deviceCheckMetaByDevice[row.deviceId] = {
      deviceId: row.deviceId,
      accountsCheckQueuedAt: row.accountsCheckQueuedAt,
      accountsCheckedAt: row.accountsCheckedAt,
    }
  }

  const platformStatesByDevice: Record<string, DevicePlatformStateView[]> = {}
  for (const row of platformStateRows) {
    const platform = row.platform.trim().toLowerCase()
    if (!isMobileMcpPlatform(platform)) continue
    const list = platformStatesByDevice[row.deviceId] ?? []
    list.push({
      deviceId: row.deviceId,
      platform,
      appInstalled: row.appInstalled,
      loginState: normalizeDevicePlatformLoginState(row.loginState),
      activeHandle: row.activeHandle,
      statusMessage: row.statusMessage,
      checkedAt: row.checkedAt,
      updatedAt: row.updatedAt,
    })
    platformStatesByDevice[row.deviceId] = list
  }

  const platformSlotsByDevice: Record<string, DevicePlatformAccountSlotView[]> = {}
  const platformSlotByAccountId = new Map<string, DevicePlatformAccountSlotView>()
  for (const row of platformSlotRows) {
    if (row.accountArchivedAt !== null) continue
    const platform = row.platform.trim().toLowerCase()
    if (!isMobileMcpPlatform(platform)) continue
    const slotNum: 1 | 2 = row.slotNumber === 2 ? 2 : 1
    const view: DevicePlatformAccountSlotView = {
      deviceId: row.deviceId,
      deviceName: row.deviceName,
      deviceState: row.deviceState,
      deviceLastSeenAt: row.deviceLastSeenAt,
      bridgeId: row.bridgeId,
      bridgeName: row.bridgeName,
      bridgeRevoked: Boolean(row.bridgeRevokedAt),
      platform,
      slotNumber: slotNum,
      accountId: row.accountId,
      accountUsername: row.accountUsername,
      accountPersona: row.accountPersona,
      sessionStatus: normalizeDevicePlatformSessionStatus(row.sessionStatus),
      detectedHandle: row.detectedHandle,
      statusMessage: row.statusMessage,
      verifiedAt: row.verifiedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }
    const list = platformSlotsByDevice[row.deviceId] ?? []
    list.push(view)
    platformSlotsByDevice[row.deviceId] = list
    platformSlotByAccountId.set(row.accountId, view)
  }

  const platformAccounts: AssignablePlatformAccountView[] = []
  for (const row of activeMobileAccounts) {
    const platform = row.platform.trim().toLowerCase()
    if (!isMobileMcpPlatform(platform)) continue
    const bound = platformSlotByAccountId.get(row.id)
    platformAccounts.push({
      accountId: row.id,
      platform,
      username: row.username,
      persona: row.persona,
      deviceId: bound && !bound.bridgeRevoked ? bound.deviceId : null,
      deviceName: bound && !bound.bridgeRevoked ? bound.deviceName : null,
      slotNumber: bound && !bound.bridgeRevoked ? bound.slotNumber : null,
      sessionStatus: bound && !bound.bridgeRevoked ? bound.sessionStatus : null,
    })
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
    platformStatesByDevice,
    platformSlotsByDevice,
    platformAccounts,
    deviceCheckMetaByDevice,
  }
}

/**
 * Binds one specific platform account (`accounts.id`) to Slot 1 or Slot 2 of a
 * physical Android device for that account's platform.
 */
export async function assignPlatformAccountToDevice(
  db: DbConnection,
  workspaceId: string,
  input: { deviceId: string; accountId: string; slotNumber?: 1 | 2 },
): Promise<{
  ok: true
  deviceId: string
  platform: MobileMcpPlatform
  accountId: string
  slotNumber: 1 | 2
  sessionStatus: DevicePlatformSessionStatus
  changed: boolean
}> {
  const deviceId = input.deviceId.trim()
  if (!deviceId) throw new WorkspaceInputError('Perangkat HP wajib dipilih')
  const accountId = input.accountId.trim()
  if (!accountId) throw new WorkspaceInputError('Akun wajib dipilih')
  const requestedSlot = normalizeSlotNumber(input.slotNumber)

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    const lockKeys = [
      `device-platform-slots:${workspaceId}:${deviceId}`,
      `platform-account-slot:${workspaceId}:${accountId}`,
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

    const allowLegacy = await canAdoptUnassignedLegacyAccounts(tx, workspaceId)
    const [account] = await tx
      .select({
        id: accounts.id,
        workspaceId: accounts.workspaceId,
        platform: accounts.platform,
        username: accounts.username,
        persona: accounts.persona,
        status: accounts.status,
        archivedAt: accounts.archivedAt,
      })
      .from(accounts)
      .where(
        and(
          eq(accounts.id, accountId),
          isNull(accounts.archivedAt),
          eq(accounts.status, 'active'),
          accountWorkspaceScope(workspaceId, allowLegacy),
        ),
      )
      .limit(1)

    if (!account) {
      throw new WorkspaceConflictError('Akun tidak ditemukan atau sudah diarsipkan')
    }

    const platform = account.platform.trim().toLowerCase()
    if (!isMobileMcpPlatform(platform)) {
      throw new WorkspaceInputError(
        `Platform "${account.platform}" tidak didukung untuk koneksi HP (hanya TikTok, Shopee, Instagram, Facebook)`,
      )
    }

    const [existing] = await tx
      .select()
      .from(devicePlatformAccountSlots)
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, workspaceId),
          eq(devicePlatformAccountSlots.accountId, accountId),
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
          `Akun @${normalizeUsername(account.username)} (${platform}) sudah terpasang di ${otherName} (Slot ${currentSlot}/2). Lepas dulu sebelum memindahkan.`,
        )
      }

      if (requestedSlot === undefined || requestedSlot === currentSlot) {
        return {
          ok: true as const,
          deviceId,
          platform,
          accountId,
          slotNumber: currentSlot,
          sessionStatus: normalizeDevicePlatformSessionStatus(existing.sessionStatus),
          changed: false,
        }
      }

      const [occupant] = await tx
        .select({
          accountId: devicePlatformAccountSlots.accountId,
          username: accounts.username,
        })
        .from(devicePlatformAccountSlots)
        .innerJoin(accounts, eq(accounts.id, devicePlatformAccountSlots.accountId))
        .where(
          and(
            eq(devicePlatformAccountSlots.workspaceId, workspaceId),
            eq(devicePlatformAccountSlots.deviceId, deviceId),
            eq(devicePlatformAccountSlots.platform, platform),
            eq(devicePlatformAccountSlots.slotNumber, requestedSlot),
          ),
        )
        .limit(1)

      if (occupant) {
        throw new WorkspaceConflictError(
          `Slot ${requestedSlot} untuk ${platform} sudah terisi akun @${normalizeUsername(occupant.username)}`,
        )
      }

      await tx
        .update(devicePlatformAccountSlots)
        .set({ slotNumber: requestedSlot, updatedAt: now })
        .where(
          and(
            eq(devicePlatformAccountSlots.workspaceId, workspaceId),
            eq(devicePlatformAccountSlots.accountId, accountId),
          ),
        )

      return {
        ok: true as const,
        deviceId,
        platform,
        accountId,
        slotNumber: requestedSlot,
        sessionStatus: normalizeDevicePlatformSessionStatus(existing.sessionStatus),
        changed: true,
      }
    }

    const slotsOnPlatform = await tx
      .select({
        accountId: devicePlatformAccountSlots.accountId,
        slotNumber: devicePlatformAccountSlots.slotNumber,
      })
      .from(devicePlatformAccountSlots)
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, workspaceId),
          eq(devicePlatformAccountSlots.deviceId, deviceId),
          eq(devicePlatformAccountSlots.platform, platform),
        ),
      )

    if (slotsOnPlatform.length >= MAX_ACCOUNTS_PER_DEVICE) {
      throw new WorkspaceConflictError(
        `Batas maksimal ${MAX_ACCOUNTS_PER_DEVICE} akun ${platform} pada HP ini sudah tercapai`,
      )
    }

    const usedNumbers = new Set(slotsOnPlatform.map((item) => item.slotNumber))
    let slotNumber: 1 | 2
    if (requestedSlot !== undefined) {
      if (usedNumbers.has(requestedSlot)) {
        throw new WorkspaceConflictError(`Slot ${requestedSlot} sudah terisi akun lain`)
      }
      slotNumber = requestedSlot
    } else {
      slotNumber = usedNumbers.has(1) ? 2 : 1
    }

    const [platformState] = await tx
      .select()
      .from(devicePlatformStates)
      .where(
        and(
          eq(devicePlatformStates.workspaceId, workspaceId),
          eq(devicePlatformStates.deviceId, deviceId),
          eq(devicePlatformStates.platform, platform),
        ),
      )
      .limit(1)

    const initialSession = deriveSessionFromPlatformState(platformState, account, slotNumber)

    await tx.insert(devicePlatformAccountSlots).values({
      workspaceId,
      deviceId,
      platform,
      slotNumber,
      accountId,
      sessionStatus: initialSession.sessionStatus,
      detectedHandle: initialSession.detectedHandle,
      statusMessage: initialSession.statusMessage,
      verifiedAt: initialSession.verifiedAt,
      createdAt: now,
      updatedAt: now,
    })

    if (account.workspaceId === workspaceId) {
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
      platform,
      accountId,
      slotNumber,
      sessionStatus: initialSession.sessionStatus,
      changed: true,
    }
  })
}

/**
 * Unbinds a specific platform account (`accounts.id`) from its phone slot.
 * If a legacy cross-platform identity slot existed on that device, preserves any
 * sibling platform accounts in `devicePlatformAccountSlots` before retiring the legacy row
 * so the detached account does not fall back to the old device via username lookup.
 */
export async function unassignPlatformAccountFromDevice(
  db: DbConnection,
  workspaceId: string,
  rawAccountId: string,
): Promise<{
  ok: true
  removed: boolean
  deviceId?: string
  platform?: MobileMcpPlatform
  slotNumber?: 1 | 2
}> {
  const accountId = rawAccountId.trim()
  if (!accountId) throw new WorkspaceInputError('ID akun wajib diisi')

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`platform-account-slot:${workspaceId}:${accountId}`}))`,
    )

    const [existing] = await tx
      .select()
      .from(devicePlatformAccountSlots)
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, workspaceId),
          eq(devicePlatformAccountSlots.accountId, accountId),
        ),
      )
      .limit(1)

    const allowLegacy = await canAdoptUnassignedLegacyAccounts(tx, workspaceId)
    const [account] = await tx
      .select({ id: accounts.id, username: accounts.username, platform: accounts.platform })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), accountWorkspaceScope(workspaceId, allowLegacy)))
      .limit(1)

    if (account) {
      const identityUsername = normalizeUsername(account.username)
      if (identityUsername) {
        const [legacySlot] = await tx
          .select()
          .from(workspaceDeviceAccountSlots)
          .where(
            and(
              eq(workspaceDeviceAccountSlots.workspaceId, workspaceId),
              eq(workspaceDeviceAccountSlots.identityUsername, identityUsername),
            ),
          )
          .limit(1)

        if (legacySlot && (!existing || legacySlot.deviceId === existing.deviceId)) {
          const siblingAccounts = await tx
            .select({ id: accounts.id, platform: accounts.platform, username: accounts.username })
            .from(accounts)
            .where(
              and(
                isNull(accounts.archivedAt),
                eq(accounts.status, 'active'),
                accountWorkspaceScope(workspaceId, allowLegacy),
              ),
            )
          const now = new Date().toISOString()
          for (const sibling of siblingAccounts) {
            if (sibling.id === accountId) continue
            if (normalizeUsername(sibling.username) !== identityUsername) continue
            const siblingPlatform = sibling.platform.trim().toLowerCase()
            if (!isMobileMcpPlatform(siblingPlatform)) continue
            await tx
              .insert(devicePlatformAccountSlots)
              .values({
                workspaceId,
                deviceId: legacySlot.deviceId,
                platform: siblingPlatform,
                slotNumber: legacySlot.slotNumber === 2 ? 2 : 1,
                accountId: sibling.id,
                sessionStatus: 'unchecked',
                createdAt: legacySlot.createdAt,
                updatedAt: now,
              })
              .onConflictDoNothing()
          }
          await tx
            .delete(workspaceDeviceAccountSlots)
            .where(
              and(
                eq(workspaceDeviceAccountSlots.workspaceId, workspaceId),
                eq(workspaceDeviceAccountSlots.identityUsername, identityUsername),
              ),
            )
        }
      }
    }

    if (!existing) {
      return { ok: true as const, removed: false }
    }

    await tx
      .delete(devicePlatformAccountSlots)
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, workspaceId),
          eq(devicePlatformAccountSlots.accountId, accountId),
        ),
      )

    const platform = isMobileMcpPlatform(existing.platform) ? existing.platform : undefined
    const slotNumber: 1 | 2 = existing.slotNumber === 2 ? 2 : 1
    return {
      ok: true as const,
      removed: true,
      deviceId: existing.deviceId,
      platform,
      slotNumber,
    }
  })
}

/**
 * Queues an on-demand read-only account inspection for one specific device or all
 * non-revoked devices in the workspace. The Windows Connector picks it up within ~30s.
 */
export async function queueDeviceAccountCheck(
  db: DbConnection,
  workspaceId: string,
  input?: { deviceId?: string; now?: number },
): Promise<{
  ok: true
  queuedDeviceIds: string[]
  queuedAt: string
}> {
  const requestedDeviceId = input?.deviceId?.trim() || undefined
  const now = new Date(input?.now ?? Date.now()).toISOString()

  if (requestedDeviceId) {
    const [target] = await db
      .select({
        deviceId: workspaceDevices.id,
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
      .where(
        and(
          eq(workspaceDevices.id, requestedDeviceId),
          eq(workspaceDevices.workspaceId, workspaceId),
        ),
      )
      .limit(1)

    if (!target || target.revokedAt) {
      throw new WorkspaceConflictError('Perangkat HP tidak ditemukan atau koneksi PC sudah dicabut')
    }

    await db
      .update(workspaceDevices)
      .set({ accountsCheckQueuedAt: now })
      .where(
        and(
          eq(workspaceDevices.id, requestedDeviceId),
          eq(workspaceDevices.workspaceId, workspaceId),
        ),
      )

    return { ok: true, queuedDeviceIds: [requestedDeviceId], queuedAt: now }
  }

  const targets = await db
    .select({ deviceId: workspaceDevices.id })
    .from(workspaceDevices)
    .innerJoin(
      workspaceBridges,
      and(
        eq(workspaceBridges.id, workspaceDevices.bridgeId),
        eq(workspaceBridges.workspaceId, workspaceDevices.workspaceId),
      ),
    )
    .where(and(eq(workspaceDevices.workspaceId, workspaceId), isNull(workspaceBridges.revokedAt)))

  const queuedDeviceIds = targets.map((t) => t.deviceId)
  if (queuedDeviceIds.length > 0) {
    await db
      .update(workspaceDevices)
      .set({ accountsCheckQueuedAt: now })
      .where(
        and(
          eq(workspaceDevices.workspaceId, workspaceId),
          inArray(workspaceDevices.id, queuedDeviceIds),
        ),
      )
  }

  return { ok: true, queuedDeviceIds, queuedAt: now }
}

/**
 * Legacy cross-platform identity slot binding (max 2 identities per device).
 * Also mirrors matching active mobile-platform accounts into `device_platform_account_slots`
 * so legacy callers and new per-platform UI stay aligned.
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

      if (group.accountIds.length > 0) {
        await tx
          .update(devicePlatformAccountSlots)
          .set({ slotNumber: requestedSlot, updatedAt: now })
          .where(
            and(
              eq(devicePlatformAccountSlots.workspaceId, workspaceId),
              eq(devicePlatformAccountSlots.deviceId, deviceId),
              inArray(devicePlatformAccountSlots.accountId, group.accountIds),
            ),
          )
      }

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

    // Mirror active mobile-platform accounts of this identity into `devicePlatformAccountSlots`.
    const matchingAccounts = await tx
      .select({
        id: accounts.id,
        platform: accounts.platform,
        username: accounts.username,
        persona: accounts.persona,
      })
      .from(accounts)
      .where(inArray(accounts.id, group.accountIds))

    for (const acc of matchingAccounts) {
      const platform = acc.platform.trim().toLowerCase()
      if (!isMobileMcpPlatform(platform)) continue
      await tx
        .insert(devicePlatformAccountSlots)
        .values({
          workspaceId,
          deviceId,
          platform,
          slotNumber,
          accountId: acc.id,
          sessionStatus: 'unchecked',
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
    }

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

    const matchingPlatformSlots = await tx
      .select({
        accountId: devicePlatformAccountSlots.accountId,
        username: accounts.username,
      })
      .from(devicePlatformAccountSlots)
      .innerJoin(accounts, eq(accounts.id, devicePlatformAccountSlots.accountId))
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, workspaceId),
          eq(devicePlatformAccountSlots.deviceId, existing.deviceId),
        ),
      )

    const accountIdsToRemove = matchingPlatformSlots
      .filter((row) => normalizeUsername(row.username) === identityUsername)
      .map((row) => row.accountId)

    if (accountIdsToRemove.length > 0) {
      await tx
        .delete(devicePlatformAccountSlots)
        .where(
          and(
            eq(devicePlatformAccountSlots.workspaceId, workspaceId),
            inArray(devicePlatformAccountSlots.accountId, accountIdsToRemove),
          ),
        )
    }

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
 * Returns a multi-key lookup map for bound physical Android phones:
 * - `id:${accountId}` (exact account binding, highest priority via `lookupDeviceSlot`)
 * - `platform:${platform}:${normalizedUsername}` (platform-specific binding)
 * - `${normalizedUsername}` (backward-compatible identity lookup)
 */
export async function getAccountDeviceSlotMap(
  db: DbConnection,
  workspaceId?: string,
): Promise<Map<string, AccountDeviceSlotSummary>> {
  const resolvedWorkspaceId = await resolveSlotWorkspaceId(db, workspaceId)
  const result = new Map<string, AccountDeviceSlotSummary>()
  if (!resolvedWorkspaceId) return result

  const [legacyRows, platformRows] = await Promise.all([
    db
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
      ),
    db
      .select({
        accountId: devicePlatformAccountSlots.accountId,
        platform: devicePlatformAccountSlots.platform,
        slotNumber: devicePlatformAccountSlots.slotNumber,
        sessionStatus: devicePlatformAccountSlots.sessionStatus,
        detectedHandle: devicePlatformAccountSlots.detectedHandle,
        statusMessage: devicePlatformAccountSlots.statusMessage,
        verifiedAt: devicePlatformAccountSlots.verifiedAt,
        username: accounts.username,
        deviceId: workspaceDevices.id,
        deviceName: workspaceDevices.name,
        deviceState: workspaceDevices.state,
        deviceLastSeenAt: workspaceDevices.lastSeenAt,
        bridgeId: workspaceBridges.id,
        bridgeName: workspaceBridges.name,
      })
      .from(devicePlatformAccountSlots)
      .innerJoin(accounts, eq(accounts.id, devicePlatformAccountSlots.accountId))
      .innerJoin(
        workspaceDevices,
        and(
          eq(workspaceDevices.id, devicePlatformAccountSlots.deviceId),
          eq(workspaceDevices.workspaceId, devicePlatformAccountSlots.workspaceId),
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
          eq(devicePlatformAccountSlots.workspaceId, resolvedWorkspaceId),
          isNull(workspaceBridges.revokedAt),
          isNull(accounts.archivedAt),
        ),
      ),
  ])

  for (const row of legacyRows) {
    const summary: AccountDeviceSlotSummary = {
      deviceId: row.deviceId,
      deviceName: row.deviceName,
      deviceState: row.deviceState,
      deviceLastSeenAt: row.deviceLastSeenAt,
      bridgeId: row.bridgeId,
      bridgeName: row.bridgeName,
      slotNumber: row.slotNumber === 2 ? 2 : 1,
    }
    result.set(`legacy:${row.identityUsername}`, summary)
    result.set(row.identityUsername, summary)
  }

  for (const row of platformRows) {
    const normalizedPlatform = row.platform.trim().toLowerCase()
    const summary: AccountDeviceSlotSummary = {
      deviceId: row.deviceId,
      deviceName: row.deviceName,
      deviceState: row.deviceState,
      deviceLastSeenAt: row.deviceLastSeenAt,
      bridgeId: row.bridgeId,
      bridgeName: row.bridgeName,
      slotNumber: row.slotNumber === 2 ? 2 : 1,
      ...(isMobileMcpPlatform(normalizedPlatform) ? { platform: normalizedPlatform } : {}),
      sessionStatus: normalizeDevicePlatformSessionStatus(row.sessionStatus),
      detectedHandle: row.detectedHandle,
      statusMessage: row.statusMessage,
      verifiedAt: row.verifiedAt,
    }
    result.set(`id:${row.accountId}`, summary)
    const normalizedUsername = normalizeUsername(row.username)
    if (normalizedUsername && normalizedPlatform) {
      result.set(`platform:${normalizedPlatform}:${normalizedUsername}`, summary)
      // Prefer TikTok or first encountered platform slot as username-only fallback so
      // legacy username-based lookups stay consistent with per-platform bindings.
      const existingFallback = result.get(normalizedUsername)
      if (!existingFallback || !existingFallback.sessionStatus || normalizedPlatform === MOBILE_MCP_PLATFORMS[0]) {
        result.set(normalizedUsername, summary)
      }
    }
  }

  return result
}
