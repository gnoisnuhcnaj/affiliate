import 'server-only'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  unggahans,
} from '@/db/schema'
import { ensureQueueRowForPlatform } from './api-auto-schedule'
import { normalizeUsername } from './auto-schedule'
import { BUSINESS_TIMEZONE } from './day-window'
import { getBrokenDeviceSlotIssue } from './device-slot-types'
import { dispatchQueueMain } from './provider-dispatch'
import {
  DEVICE_SCHEDULE_BUFFER_MINUTES,
  findConflictingDeviceEntry,
  findNextAvailableDeviceSlot,
  normalizeFutureScheduledAt,
} from './publication-scheduling'
import { listActiveDeviceScheduleEntries } from './tiktok-cart-scheduling'
import { getAccountDeviceSlotMap, lookupDeviceSlot } from './workspaces/device-account-slots'

export const SCHEDULE_ALL_PLATFORM_ORDER = ['tiktok', 'instagram', 'facebook', 'shopee'] as const

const wibClockFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: BUSINESS_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
})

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
  const slotMap = await getAccountDeviceSlotMap(db)
  const deviceSlot = slotMap.get(identity) ?? null
  if (!deviceSlot) {
    return {
      ok: false,
      error: `Akun @${identity} belum terpasang ke slot HP — pasang di Accounts → Koneksi perangkat terlebih dahulu`,
      statusCode: 400,
    }
  }

  const [allActiveAccounts, existingUploads, existingStages] = await Promise.all([
    db
      .select({ id: accounts.id, platform: accounts.platform, username: accounts.username })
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
  ])

  const accountByPlatform = new Map<string, { id: string; platform: string; username: string }>()
  for (const acc of allActiveAccounts) {
    if (normalizeUsername(acc.username) !== identity) continue
    if (!accountByPlatform.has(acc.platform)) {
      accountByPlatform.set(acc.platform, acc)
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
      availablePlatforms.has(platform) &&
      !publishedPlatforms.has(platform) &&
      !busyPlatforms.has(platform),
  )

  if (unscheduledPlatforms.length === 0) {
    return {
      ok: false,
      error: 'Semua platform yang memiliki akun sudah terjadwal atau sudah terbit',
      statusCode: 409,
    }
  }

  const targetPlatforms: Array<(typeof SCHEDULE_ALL_PLATFORM_ORDER)[number]> = []
  const skippedPlatforms: Array<{
    platform: (typeof SCHEDULE_ALL_PLATFORM_ORDER)[number]
    reason: string
  }> = []

  for (const platform of unscheduledPlatforms) {
    const acc = accountByPlatform.get(platform)
    const platformSlot = acc
      ? lookupDeviceSlot(slotMap, { id: acc.id, platform, username: acc.username })
      : deviceSlot
    const broken = getBrokenDeviceSlotIssue(platformSlot, platform)
    if (broken) {
      skippedPlatforms.push({ platform, reason: broken.message })
    } else {
      targetPlatforms.push(platform)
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

  const activeEntries = await listActiveDeviceScheduleEntries(db, deviceSlot.deviceId)
  let blockStartIso: string
  if (input.startScheduledAt) {
    const parsed = normalizeFutureScheduledAt(input.startScheduledAt, now)
    if (!parsed) {
      return { ok: false, error: 'Jam mulai blok wajib berupa waktu ISO masa depan yang valid', statusCode: 400 }
    }
    blockStartIso = parsed
  } else {
    blockStartIso = findNextAvailableDeviceSlot(activeEntries, identity, {
      afterMs: now,
      requireFullHourBlock: true,
      subSlotCount: targetPlatforms.length,
    })
  }

  const blockStartMs = Date.parse(blockStartIso)
  const stepMs = DEVICE_SCHEDULE_BUFFER_MINUTES * 60_000
  const planned = targetPlatforms.map((platform, idx) => ({
    platform,
    scheduledAt: new Date(blockStartMs + idx * stepMs).toISOString(),
  }))

  // Pre-check every sub-slot before writing so a cross-account 1-hour block collision aborts cleanly upfront.
  for (const item of planned) {
    const conflict = findConflictingDeviceEntry(item.scheduledAt, activeEntries, undefined, {
      currentUsername: identity,
    })
    if (conflict) {
      const wibTime = wibClockFormatter.format(new Date(conflict.scheduledAt))
      const conflictHandle = conflict.accountUsername.replace(/^@+/, '')
      return {
        ok: false,
        error: `Jadwal bentrok di ${deviceSlot.deviceName} dengan blok 1 jam @${conflictHandle} (${conflict.platform} · ${wibTime} WIB)`,
        statusCode: 409,
      }
    }
  }

  const scheduled: ScheduleAllPlatformItem[] = []
  for (let i = 0; i < planned.length; i += 1) {
    const item = planned[i]!
    const queueId = await ensureQueueRowForPlatform(db, content.id, item.platform)
    if (!queueId) {
      return {
        ok: false,
        error: `Gagal menyiapkan baris antrean untuk platform ${item.platform}`,
        statusCode: 400,
      }
    }
    const dispatched = await dispatchQueueMain(
      db,
      queueId,
      i === 0 ? input.expectedRevision : undefined,
      item.scheduledAt,
    )
    if (!dispatched.ok) {
      return {
        ok: false,
        error: dispatched.error ?? `Gagal menjadwalkan platform ${item.platform}`,
        statusCode: /bentrok|sedang diproses|sudah berubah/i.test(dispatched.error ?? '') ? 409 : 400,
      }
    }
    scheduled.push({ platform: item.platform, queueId, scheduledAt: item.scheduledAt })
  }

  return {
    ok: true,
    blockStartAt: blockStartIso,
    deviceName: deviceSlot.deviceName,
    scheduled,
    ...(skippedPlatforms.length > 0 ? { skippedPlatforms } : {}),
  }
}
