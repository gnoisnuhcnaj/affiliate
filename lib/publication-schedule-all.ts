import 'server-only'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  unggahans,
} from '@/db/schema'
import { getIdentityCrossPostPrefs } from './account-crosspost-prefs'
import { ensureQueueRowForPlatform } from './api-auto-schedule'
import { accountIdentityKey, normalizeUsername } from './auto-schedule'
import { BUSINESS_TIMEZONE } from './day-window'
import { getBrokenDeviceSlotIssue, type AccountDeviceSlotSummary } from './device-slot-types'
import { dispatchQueueMain } from './provider-dispatch'
import { usesMobileMcpForRow } from './publication-dispatch'
import { getOrCreatePublication } from './publication-draft'
import {
  DEVICE_SCHEDULE_BUFFER_MINUTES,
  findConflictingDeviceEntry,
  findNextAvailableDeviceSlot,
  normalizeFutureScheduledAt,
  type DeviceCalendarBusyEntry,
} from './publication-scheduling'
import { listActiveDeviceScheduleEntries } from './tiktok-cart-scheduling'
import { getAccountDeviceSlotMap, lookupDeviceSlot } from './workspaces/device-account-slots'

export const SCHEDULE_ALL_PLATFORM_ORDER = ['tiktok', 'instagram', 'facebook', 'shopee'] as const

const WIB_OFFSET_MS = 7 * 60 * 60_000

const wibClockFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: BUSINESS_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
})

function getCrossPostSkipReason(
  platform: string,
  crossPostPrefs: { instagramToFacebook: boolean; instagramToThreads: boolean },
  hasInstagramTarget: boolean,
): string | null {
  if (!hasInstagramTarget) return null
  if (platform === 'facebook' && crossPostPrefs.instagramToFacebook) {
    return 'Cross-post otomatis aktif dari Instagram (tidak perlu jadwal upload Facebook terpisah)'
  }
  if (platform === 'threads' && crossPostPrefs.instagramToThreads) {
    return 'Cross-post otomatis aktif dari Instagram (tidak perlu jadwal upload Threads terpisah)'
  }
  return null
}

function formatScheduleAllPlatformLabel(
  platform: (typeof SCHEDULE_ALL_PLATFORM_ORDER)[number],
): string {
  if (platform === 'tiktok') return 'TikTok'
  if (platform === 'instagram') return 'Instagram'
  if (platform === 'facebook') return 'Facebook'
  return 'Shopee'
}

class ScheduleAllRollback extends Error {
  readonly result: Extract<ScheduleAllPlatformsResult, { ok: false }>

  constructor(result: Extract<ScheduleAllPlatformsResult, { ok: false }>) {
    super(result.error)
    this.result = result
  }
}

function formatCollisionError(
  deviceName: string,
  identity: string,
  conflict: DeviceCalendarBusyEntry,
): string {
  const wibTime = wibClockFormatter.format(new Date(conflict.scheduledAt))
  const conflictHandle = conflict.accountUsername.replace(/^@+/, '')
  const sameAccount = normalizeUsername(conflict.accountUsername) === identity
  return sameAccount
    ? `Jadwal bentrok di ${deviceName} dengan @${conflictHandle} (${conflict.platform} · ${wibTime} WIB) — beri jeda minimal ${DEVICE_SCHEDULE_BUFFER_MINUTES} menit`
    : `Jadwal bentrok di ${deviceName} dengan blok 1 jam @${conflictHandle} (${conflict.platform} · ${wibTime} WIB)`
}

export interface ScheduleAllPlatformItem {
  platform: (typeof SCHEDULE_ALL_PLATFORM_ORDER)[number]
  queueId: string
  scheduledAt: string
}

export type ScheduleAllPlatformsResult =
  | {
      ok: true
      blockStartAt: string
      deviceName: string
      scheduled: ScheduleAllPlatformItem[]
      skippedPlatforms?: Array<{
        platform: (typeof SCHEDULE_ALL_PLATFORM_ORDER)[number]
        reason: string
      }>
    }
  | {
      ok: false
      error: string
      statusCode?: number
    }

/**
 * Schedule every remaining Mobile MCP platform (`tiktok`, `instagram`, `facebook`, `shopee`)
 * for one Content inside a single exclusive 1-hour account block (`+00`, `+15`, `+30`, `+45` min).
 */
export async function scheduleAllPlatformsForContent(
  db: DbConnection,
  input: {
    contentId: string
    startScheduledAt?: string
    expectedRevision?: number
    /** Only these platforms; omitted means every one that is still open. */
    platforms?: readonly (typeof SCHEDULE_ALL_PLATFORM_ORDER)[number][]
  },
  now = Date.now(),
): Promise<ScheduleAllPlatformsResult> {
  const [content] = await db
    .select({ id: contents.id, accountUsername: contents.accountUsername })
    .from(contents)
    .where(eq(contents.id, input.contentId))
    .limit(1)
  if (!content) return { ok: false, error: 'Content tidak ditemukan', statusCode: 404 }
  if (!content.accountUsername?.trim()) {
    return { ok: false, error: 'Pilih akun Content terlebih dahulu sebelum menjadwalkan semua platform', statusCode: 400 }
  }

  const identity = normalizeUsername(content.accountUsername)
  const [slotMap, allActiveAccounts, existingUploads, existingStages, crossPostPrefs] = await Promise.all([
    getAccountDeviceSlotMap(db),
    db
      .select({
        id: accounts.id,
        platform: accounts.platform,
        username: accounts.username,
        groupName: accounts.groupName,
        automateTool: accounts.automateTool,
        postnifyIntegrationId: accounts.postnifyIntegrationId,
        postnifyStatus: accounts.postnifyStatus,
        cartStatus: accounts.tiktokCartStatus,
      })
      .from(accounts)
      .where(and(isNull(accounts.archivedAt), inArray(accounts.platform, [...SCHEDULE_ALL_PLATFORM_ORDER]))),
    db
      .select({ platform: unggahans.platform })
      .from(unggahans)
      .where(eq(unggahans.contentId, content.id)),
    db
      .select({
        platform: autoScheduleQueue.platform,
        status: autoScheduleStages.status,
      })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .where(and(eq(autoScheduleQueue.contentId, content.id), eq(autoScheduleStages.kind, 'main'))),
    getIdentityCrossPostPrefs(db, identity),
  ])

  const accountByPlatform = new Map<
    string,
    {
      id: string
      platform: string
      username: string
      automateTool: string
      postnifyIntegrationId: string | null
      postnifyStatus: string | null
      cartStatus: string
    }
  >()
  for (const acc of allActiveAccounts) {
    if (accountIdentityKey(acc) !== identity) continue
    if (!accountByPlatform.has(acc.platform)) {
      accountByPlatform.set(acc.platform, acc)
    }
  }

  const hasAnyBoundSlot =
    slotMap.has(identity) ||
    [...accountByPlatform.values()].some(
      (acc) =>
        lookupDeviceSlot(slotMap, { id: acc.id, platform: acc.platform, username: acc.username }) !== null,
    )
  if (!hasAnyBoundSlot) {
    return {
      ok: false,
      error: `Akun @${identity} belum terpasang ke slot HP — pasang di Account → Devices terlebih dahulu`,
      statusCode: 400,
    }
  }

  const availablePlatforms = new Set(accountByPlatform.keys())
  const publishedPlatforms = new Set(existingUploads.map((row) => row.platform))
  const busyPlatforms = new Set(
    existingStages
      .filter((row) => row.status === 'submitting' || row.status === 'progress' || row.status === 'unknown' || row.status === 'completed')
      .map((row) => row.platform),
  )

  const unscheduledPlatforms = SCHEDULE_ALL_PLATFORM_ORDER.filter(
    (platform) =>
      (input.platforms?.includes(platform) ?? true) &&
      availablePlatforms.has(platform) &&
      !publishedPlatforms.has(platform) &&
      !busyPlatforms.has(platform),
  )

  if (unscheduledPlatforms.length === 0) {
    return {
      ok: false,
      error: input.platforms
        ? 'Platform yang dipilih belum punya akun, sudah terjadwal, atau sudah terbit'
        : 'Semua platform yang memiliki akun sudah terjadwal atau sudah terbit',
      statusCode: 409,
    }
  }

  const targetPlatforms: Array<{
    platform: (typeof SCHEDULE_ALL_PLATFORM_ORDER)[number]
    account: {
      id: string
      platform: string
      username: string
      automateTool: string
      postnifyIntegrationId: string | null
      postnifyStatus: string | null
    }
    slot: AccountDeviceSlotSummary
  }> = []
  const skippedPlatforms: Array<{
    platform: (typeof SCHEDULE_ALL_PLATFORM_ORDER)[number]
    reason: string
  }> = []

  const hasInstagramTarget =
    publishedPlatforms.has('instagram') ||
    (input.platforms
      ? input.platforms.includes('instagram') || busyPlatforms.has('instagram')
      : availablePlatforms.has('instagram'))

  for (const platform of unscheduledPlatforms) {
    const crossPostSkipReason = getCrossPostSkipReason(platform, crossPostPrefs, hasInstagramTarget)
    if (crossPostSkipReason) {
      skippedPlatforms.push({
        platform,
        reason: crossPostSkipReason,
      })
      continue
    }
    const acc = accountByPlatform.get(platform)
    if (!acc) continue
    // Chosen platforms only: the bulk action keeps accepting accounts whose cart was never reviewed.
    if (input.platforms && platform === 'shopee' && acc.cartStatus !== 'ready') {
      skippedPlatforms.push({ platform, reason: 'Keranjang Shopee akun ini belum aktif' })
      continue
    }
    const platformSlot = lookupDeviceSlot(slotMap, {
      id: acc.id,
      platform,
      username: acc.username,
    })
    if (!platformSlot) {
      skippedPlatforms.push({
        platform,
        reason: `Akun ${formatScheduleAllPlatformLabel(platform)} @${identity} belum terpasang ke slot HP — pasang di Account → Devices terlebih dahulu`,
      })
      continue
    }
    const broken = getBrokenDeviceSlotIssue(platformSlot, platform)
    if (broken) {
      skippedPlatforms.push({ platform, reason: broken.message })
    } else {
      targetPlatforms.push({ platform, account: acc, slot: platformSlot })
    }
  }

  if (targetPlatforms.length === 0) {
    return {
      ok: false,
      error:
        skippedPlatforms[0]?.reason ??
        'Semua platform yang tersisa memiliki sesi HP yang bermasalah — periksa halaman Accounts',
      statusCode: 400,
    }
  }

  const stepMs = DEVICE_SCHEDULE_BUFFER_MINUTES * 60_000
  let explicitStartIso: string | null = null
  if (input.startScheduledAt) {
    const parsed = normalizeFutureScheduledAt(input.startScheduledAt, now)
    if (!parsed) {
      return { ok: false, error: 'Jam mulai blok wajib berupa waktu ISO masa depan yang valid', statusCode: 400 }
    }
    explicitStartIso = parsed

    // Reject any explicit start time (including 1-platform schedules) whose duration crosses
    // the WIB clock-hour boundary, measured down to exact seconds/milliseconds.
    const blockStartMs = Date.parse(explicitStartIso)
    const startWibDate = new Date(blockStartMs + WIB_OFFSET_MS)
    const startWibMinute = startWibDate.getUTCMinutes()
    const startWibSecond = startWibDate.getUTCSeconds()
    const startWibMs = startWibDate.getUTCMilliseconds()
    const totalBlockMinutes = targetPlatforms.length * DEVICE_SCHEDULE_BUFFER_MINUTES
    const endWithinHourMs =
      startWibMinute * 60_000 +
      startWibSecond * 1_000 +
      startWibMs +
      totalBlockMinutes * 60_000
    if (endWithinHourMs > 60 * 60_000) {
      const startWibHour = String(startWibDate.getUTCHours()).padStart(2, '0')
      return {
        ok: false,
        error: `Semua platform untuk 1 akun harus selesai dalam 1 blok jam yang sama (${totalBlockMinutes} mnt) — mulai lebih awal di jam ${startWibHour}:00 WIB`,
        statusCode: 400,
      }
    }
  }

  // Sort device IDs deterministically so multi-device advisory locks never deadlock.
  const distinctDeviceIds = [...new Set(targetPlatforms.map((item) => item.slot.deviceId))].sort()
  const deviceName = [...new Set(targetPlatforms.map((item) => item.slot.deviceName))].join(', ')

  // Pre-check each platform against its own device's active schedule before creating queue rows.
  if (explicitStartIso) {
    const precheckEntriesByDevice = new Map<string, DeviceCalendarBusyEntry[]>(
      await Promise.all(
        distinctDeviceIds.map(async (deviceId) => [
          deviceId,
          await listActiveDeviceScheduleEntries(db, deviceId),
        ] as const),
      ),
    )
    const explicitStartMs = Date.parse(explicitStartIso)
    for (let idx = 0; idx < targetPlatforms.length; idx += 1) {
      const target = targetPlatforms[idx]!
      const targetIso = new Date(explicitStartMs + idx * stepMs).toISOString()
      const deviceEntries = precheckEntriesByDevice.get(target.slot.deviceId) ?? []
      const conflict = findConflictingDeviceEntry(targetIso, deviceEntries, undefined, {
        currentUsername: identity,
      })
      if (conflict) {
        return {
          ok: false,
          error: formatCollisionError(target.slot.deviceName, identity, conflict),
          statusCode: 409,
        }
      }
    }
  }

  // The planner calls a Content ready from the rendered caption template, before anyone
  // opened it in the Workspace. Create that same default draft here so dispatch can read it.
  await getOrCreatePublication(db, content.id)

  const prepared: Array<{
    platform: (typeof SCHEDULE_ALL_PLATFORM_ORDER)[number]
    slot: AccountDeviceSlotSummary
    queueId: string
    isMobileMcp: boolean
  }> = []
  for (const target of targetPlatforms) {
    const queueId = await ensureQueueRowForPlatform(db, content.id, target.platform)
    if (!queueId) {
      return {
        ok: false,
        error: `Gagal menyiapkan baris antrean untuk platform ${target.platform}`,
        statusCode: 400,
      }
    }
    prepared.push({
      platform: target.platform,
      slot: target.slot,
      queueId,
      isMobileMcp: usesMobileMcpForRow({
        platform: target.platform,
        providerId: target.account.automateTool,
        integrationId: target.account.postnifyIntegrationId,
        connectionStatus: target.account.postnifyStatus,
        deviceSlot: target.slot,
      }),
    })
  }

  const allMobileMcp = prepared.every((item) => item.isMobileMcp)
  if (allMobileMcp) {
    try {
      const committed = await db.transaction(async (transaction) => {
        const tx = transaction as DbConnection
        for (const deviceId of distinctDeviceIds) {
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${`mobile-schedule-device:${deviceId}`}))`,
          )
        }

        const lockedEntriesByDevice = new Map<string, DeviceCalendarBusyEntry[]>()
        for (const deviceId of distinctDeviceIds) {
          lockedEntriesByDevice.set(deviceId, await listActiveDeviceScheduleEntries(tx, deviceId))
        }

        const blockStartIso =
          explicitStartIso ??
          findNextAvailableDeviceSlot(
            lockedEntriesByDevice.get(prepared[0]!.slot.deviceId) ?? [],
            identity,
            {
              afterMs: now,
              requireFullHourBlock: true,
              subSlotCount: prepared.length,
              entriesBySubSlot: prepared.map(
                (item) => lockedEntriesByDevice.get(item.slot.deviceId) ?? [],
              ),
            },
          )
        const blockStartMs = Date.parse(blockStartIso)
        const planned = prepared.map((item, idx) => ({
          ...item,
          scheduledAt: new Date(blockStartMs + idx * stepMs).toISOString(),
        }))

        // Re-verify every platform's sub-slot on its own locked device before any stage mutation.
        for (const item of planned) {
          const deviceEntries = lockedEntriesByDevice.get(item.slot.deviceId) ?? []
          const conflict = findConflictingDeviceEntry(item.scheduledAt, deviceEntries, item.queueId, {
            currentUsername: identity,
          })
          if (conflict) {
            throw new ScheduleAllRollback({
              ok: false,
              error: formatCollisionError(item.slot.deviceName, identity, conflict),
              statusCode: 409,
            })
          }
        }

        const txScheduled: ScheduleAllPlatformItem[] = []
        for (let i = 0; i < planned.length; i += 1) {
          const item = planned[i]!
          const dispatched = await dispatchQueueMain(
            tx,
            item.queueId,
            i === 0 ? input.expectedRevision : undefined,
            item.scheduledAt,
            {
              now,
              inTransaction: true,
              skipDeviceLock: true,
              deviceSlot: item.slot,
            },
          )
          if (!dispatched.ok) {
            throw new ScheduleAllRollback({
              ok: false,
              error: dispatched.error ?? `Gagal menjadwalkan platform ${item.platform}`,
              statusCode: /bentrok|sedang diproses|sudah berubah/i.test(dispatched.error ?? '') ? 409 : 400,
            })
          }
          txScheduled.push({ platform: item.platform, queueId: item.queueId, scheduledAt: item.scheduledAt })
        }

        return { blockStartIso, scheduled: txScheduled }
      })

      return {
        ok: true,
        blockStartAt: committed.blockStartIso,
        deviceName,
        scheduled: committed.scheduled,
        ...(skippedPlatforms.length > 0 ? { skippedPlatforms } : {}),
      }
    } catch (error) {
      if (error instanceof ScheduleAllRollback) return error.result
      throw error
    }
  }

  // Fallback path when at least one target uses an external cloud provider (avoid holding DB locks across HTTP).
  const activeEntriesByDevice = new Map<string, DeviceCalendarBusyEntry[]>(
    await Promise.all(
      distinctDeviceIds.map(async (deviceId) => [
        deviceId,
        await listActiveDeviceScheduleEntries(db, deviceId),
      ] as const),
    ),
  )
  const blockStartIso =
    explicitStartIso ??
    findNextAvailableDeviceSlot(
      activeEntriesByDevice.get(prepared[0]!.slot.deviceId) ?? [],
      identity,
      {
        afterMs: now,
        requireFullHourBlock: true,
        subSlotCount: prepared.length,
        entriesBySubSlot: prepared.map(
          (item) => activeEntriesByDevice.get(item.slot.deviceId) ?? [],
        ),
      },
    )
  const blockStartMs = Date.parse(blockStartIso)
  const planned = prepared.map((item, idx) => ({
    ...item,
    scheduledAt: new Date(blockStartMs + idx * stepMs).toISOString(),
  }))

  const scheduled: ScheduleAllPlatformItem[] = []
  for (let i = 0; i < planned.length; i += 1) {
    const item = planned[i]!
    const dispatched = await dispatchQueueMain(
      db,
      item.queueId,
      i === 0 ? input.expectedRevision : undefined,
      item.scheduledAt,
      { now, deviceSlot: item.slot },
    )
    if (!dispatched.ok) {
      return {
        ok: false,
        error: dispatched.error ?? `Gagal menjadwalkan platform ${item.platform}`,
        statusCode: /bentrok|sedang diproses|sudah berubah/i.test(dispatched.error ?? '') ? 409 : 400,
      }
    }
    scheduled.push({ platform: item.platform, queueId: item.queueId, scheduledAt: item.scheduledAt })
  }

  return {
    ok: true,
    blockStartAt: blockStartIso,
    deviceName,
    scheduled,
    ...(skippedPlatforms.length > 0 ? { skippedPlatforms } : {}),
  }
}
