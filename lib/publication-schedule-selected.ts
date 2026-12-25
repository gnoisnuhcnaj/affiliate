import 'server-only'
import { eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { contents } from '@/db/schema'
import { getIdentityCrossPostPrefs } from './account-crosspost-prefs'
import { ensureQueueRowForPlatform } from './api-auto-schedule'
import { normalizeUsername } from './auto-schedule'
import { dispatchQueueMain } from './provider-dispatch'
import { getOrCreatePublication } from './publication-draft'
import { SCHEDULE_ALL_PLATFORM_ORDER, scheduleAllPlatformsForContent } from './publication-schedule-all'
import { findNextAvailableDeviceSlot, normalizeFutureScheduledAt } from './publication-scheduling'
import type { RegisterPlatform } from './register-publication-plan'

export type ScheduleSelectedResult =
  | {
      ok: true
      blockStartAt: string
      scheduled: Array<{ platform: RegisterPlatform; queueId: string; scheduledAt: string }>
      skippedPlatforms: Array<{ platform: RegisterPlatform; reason: string }>
    }
  | { ok: false; error: string; statusCode: number }

/**
 * Schedule exactly the platforms ticked while registering a Content: phone
 * platforms share one hour block, Threads goes through Buffer at its start.
 *
 * Threads is attempted only after the phone block is committed, so a clash on
 * the phone never leaves a lone Threads post behind.
 */
export async function scheduleSelectedPlatforms(
  db: DbConnection,
  input: { contentId: string; platforms: readonly RegisterPlatform[]; startScheduledAt?: string },
  now = Date.now(),
): Promise<ScheduleSelectedResult> {
  const phonePlatforms = SCHEDULE_ALL_PLATFORM_ORDER.filter((platform) => input.platforms.includes(platform))
  const scheduled: Extract<ScheduleSelectedResult, { ok: true }>['scheduled'] = []
  const skippedPlatforms: Extract<ScheduleSelectedResult, { ok: true }>['skippedPlatforms'] = []
  let blockStartAt: string | null = null

  if (phonePlatforms.length > 0) {
    const phone = await scheduleAllPlatformsForContent(
      db,
      { contentId: input.contentId, startScheduledAt: input.startScheduledAt, platforms: phonePlatforms },
      now,
    )
    if (!phone.ok) return { ok: false, error: phone.error, statusCode: phone.statusCode ?? 400 }
    blockStartAt = phone.blockStartAt
    scheduled.push(...phone.scheduled)
    skippedPlatforms.push(...(phone.skippedPlatforms ?? []))
  }

  if (input.platforms.includes('threads')) {
    const [content] = await db
      .select({ accountUsername: contents.accountUsername })
      .from(contents)
      .where(eq(contents.id, input.contentId))
      .limit(1)
    if (!content) return { ok: false, error: 'Content tidak ditemukan', statusCode: 404 }
    const identity = normalizeUsername(content.accountUsername ?? '')
    if (!identity) return { ok: false, error: 'Pilih akun Content terlebih dahulu', statusCode: 400 }

    if (blockStartAt === null && input.startScheduledAt) {
      blockStartAt = normalizeFutureScheduledAt(input.startScheduledAt, now)
      if (!blockStartAt) return { ok: false, error: 'Jadwal wajib berupa waktu ISO masa depan yang valid', statusCode: 400 }
    }
    blockStartAt ??= findNextAvailableDeviceSlot([], identity, { afterMs: now, requireFullHourBlock: true, subSlotCount: 1 })

    const reason = await scheduleThreads(db, input.contentId, identity, scheduled, blockStartAt, now)
    if (reason) skippedPlatforms.push({ platform: 'threads', reason })
  }

  if (scheduled.length === 0 || blockStartAt === null) {
    return { ok: false, error: skippedPlatforms[0]?.reason ?? 'Pilih minimal satu platform', statusCode: 400 }
  }
  return { ok: true, blockStartAt, scheduled, skippedPlatforms }
}

/** Returns why Threads was not scheduled, or null after adding it to `scheduled`. */
async function scheduleThreads(
  db: DbConnection,
  contentId: string,
  identity: string,
  scheduled: Extract<ScheduleSelectedResult, { ok: true }>['scheduled'],
  scheduledAt: string,
  now: number,
): Promise<string | null> {
  try {
    const prefs = await getIdentityCrossPostPrefs(db, identity)
    if (prefs.instagramToThreads && scheduled.some((item) => item.platform === 'instagram')) {
      return 'Threads ikut cross-post Instagram, jadi tidak dijadwalkan terpisah'
    }
    await getOrCreatePublication(db, contentId)
    const queueId = await ensureQueueRowForPlatform(db, contentId, 'threads')
    if (!queueId) return 'Akun Threads belum terdaftar'
    const result = await dispatchQueueMain(db, queueId, undefined, scheduledAt, { now })
    if (!result.ok) return result.error ?? 'Threads gagal dijadwalkan'
    scheduled.push({ platform: 'threads', queueId, scheduledAt })
    return null
  } catch (error) {
    // The phone block is already committed; losing it to a Buffer outage would
    // report a schedule that exists as one that does not.
    console.error('Schedule Threads failed:', error)
    return 'Threads gagal dijadwalkan, periksa di Workspace'
  }
}
