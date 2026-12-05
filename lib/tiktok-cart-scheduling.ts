import 'server-only'
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  products,
  tiktokCartJobs,
  unggahanCartProducts,
  unggahanProducts,
  unggahans,
} from '@/db/schema'
import { normalizeUsername } from './auto-schedule'
import { cartCountIsComplete } from './cart-status'
import { BUSINESS_TIMEZONE } from './day-window'
import type { AccountDeviceSlotSummary } from './device-slot-types'
import {
  DEVICE_ACCOUNT_BLOCK_MINUTES,
  findConflictingDeviceEntry,
  findNextAvailableDeviceSlot,
  normalizeFutureScheduledAt,
  type DeviceCalendarBusyEntry,
} from './publication-scheduling'
import { getAccountDeviceSlotMap } from './workspaces/device-account-slots'
import type { TikTokCartStatus } from './api-accounts'

const wibClockFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: BUSINESS_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
})

export type PendingTikTokCartEligibility =
  | 'ready_to_schedule'
  | 'account_unreviewed'
  | 'account_not_ready'
  | 'no_device_slot'
  | 'missing_post_url'

export interface PendingTikTokCartItem {
  unggahanId: string
  contentId: string
  contentCode: string | null
  linkUpload: string
  uploadedAt: string
  daysSinceUpload: number
  accountId: string
  accountUsername: string
  tiktokCartStatus: TikTokCartStatus
  deviceSlot: AccountDeviceSlotSummary | null
  products: Array<{ id: string; name: string; inCart: boolean }>
  activeJob: {
    id: string
    status: string
    scheduledAt: string
    failureCode: string | null
    failureMessage: string | null
    failureScreenshotKey: string | null
  } | null
  eligibility: PendingTikTokCartEligibility
}

/**
 * Load all active scheduled/in-flight entries (both content upload stages AND delayed TikTok cart jobs)
 * for a single physical Android device, used for 1-hour account block enforcement and smart slotting.
 */
export async function listActiveDeviceScheduleEntries(
  db: DbConnection,
  deviceId: string,
): Promise<DeviceCalendarBusyEntry[]> {
  const [stageRows, cartRows] = await Promise.all([
    db
      .select({
        queueId: autoScheduleQueue.id,
        contentId: autoScheduleQueue.contentId,
        contentCode: contents.contentCode,
        accountId: accounts.id,
        accountUsername: accounts.username,
        platform: autoScheduleQueue.platform,
        scheduledAt: autoScheduleStages.scheduledAt,
        status: autoScheduleStages.status,
      })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
      .innerJoin(accounts, eq(accounts.id, autoScheduleQueue.accountId))
      .where(
        and(
          eq(autoScheduleStages.providerId, 'mobile-mcp'),
          eq(autoScheduleStages.providerAccountId, deviceId),
          eq(autoScheduleStages.kind, 'main'),
          inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown']),
          isNotNull(autoScheduleStages.scheduledAt),
        ),
      )
      .orderBy(asc(autoScheduleStages.scheduledAt)),
    db
      .select({
        jobId: tiktokCartJobs.id,
        contentId: tiktokCartJobs.contentId,
        contentCode: contents.contentCode,
        accountId: accounts.id,
        accountUsername: accounts.username,
        scheduledAt: tiktokCartJobs.scheduledAt,
        status: tiktokCartJobs.status,
      })
      .from(tiktokCartJobs)
      .innerJoin(contents, eq(contents.id, tiktokCartJobs.contentId))
      .innerJoin(accounts, eq(accounts.id, tiktokCartJobs.accountId))
      .where(
        and(
          eq(tiktokCartJobs.deviceId, deviceId),
          inArray(tiktokCartJobs.status, ['scheduled', 'running', 'unknown']),
        ),
      )
      .orderBy(asc(tiktokCartJobs.scheduledAt)),
  ])

  const entries: DeviceCalendarBusyEntry[] = [
    ...stageRows.map((row) => ({
      queueId: row.queueId,
      contentId: row.contentId,
      contentCode: row.contentCode,
      accountId: row.accountId,
      accountUsername: row.accountUsername,
      platform: row.platform,
      scheduledAt: row.scheduledAt!,
      status: row.status,
      jobKind: 'content_upload' as const,
    })),
    ...cartRows.map((row) => ({
      queueId: `cart:${row.jobId}`,
      contentId: row.contentId,
      contentCode: row.contentCode,
      accountId: row.accountId,
      accountUsername: row.accountUsername,
      platform: 'tiktok',
      scheduledAt: row.scheduledAt,
      status: row.status,
      jobKind: 'tiktok_cart' as const,
    })),
  ]

  return entries.sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
}

function normalizeCartStatus(value: string | null | undefined): TikTokCartStatus {
  if (value === 'ready' || value === 'not_ready') return value
  return 'unreviewed'
}

function computeDaysSinceUpload(uploadedAt: string, nowMs: number): number {
  const parsed = uploadedAt.includes('T')
    ? Date.parse(uploadedAt)
    : Date.parse(`${uploadedAt}T00:00:00+07:00`)
  if (!Number.isFinite(parsed)) return 0
  return Math.max(0, Math.floor((nowMs - parsed) / (24 * 60 * 60_000)))
}

/**
 * List every TikTok Unggahan whose yellow cart is still incomplete, enriched with
 * the account's cart readiness status, bound HP slot, marketed products, and any scheduled cart job.
 */
export async function listPendingTikTokCartItems(
  db: DbConnection,
  now = Date.now(),
): Promise<PendingTikTokCartItem[]> {
  const [tikTokUploads, slotMap] = await Promise.all([
    db
      .select({
        unggahanId: unggahans.id,
        contentId: unggahans.contentId,
        contentCode: contents.contentCode,
        linkUpload: unggahans.linkUpload,
        uploadedAt: unggahans.uploadedAt,
        cartConfirmed: unggahans.cartConfirmed,
        accountId: accounts.id,
        accountUsername: accounts.username,
        accountArchivedAt: accounts.archivedAt,
        tiktokCartStatus: accounts.tiktokCartStatus,
      })
      .from(unggahans)
      .innerJoin(contents, eq(contents.id, unggahans.contentId))
      .innerJoin(accounts, eq(accounts.id, unggahans.socialAccountId))
      .where(eq(unggahans.platform, 'tiktok'))
      .orderBy(desc(unggahans.uploadedAt), desc(unggahans.createdAt)),
    getAccountDeviceSlotMap(db),
  ])

  const uploadIds = tikTokUploads.map((row) => row.unggahanId)
  if (uploadIds.length === 0) return []

  const [marketedRows, cartedRows, jobRows] = await Promise.all([
    db
      .select({
        unggahanId: unggahanProducts.unggahanId,
        productId: products.id,
        productName: products.name,
        position: unggahanProducts.position,
      })
      .from(unggahanProducts)
      .innerJoin(products, eq(products.id, unggahanProducts.productId))
      .where(inArray(unggahanProducts.unggahanId, uploadIds))
      .orderBy(asc(unggahanProducts.position)),
    db
      .select({
        unggahanId: unggahanCartProducts.unggahanId,
        productId: unggahanCartProducts.productId,
      })
      .from(unggahanCartProducts)
      .where(inArray(unggahanCartProducts.unggahanId, uploadIds)),
    db
      .select()
      .from(tiktokCartJobs)
      .where(inArray(tiktokCartJobs.unggahanId, uploadIds))
      .orderBy(desc(tiktokCartJobs.createdAt)),
  ])

  const productsByUpload = new Map<string, Array<{ id: string; name: string }>>()
  for (const row of marketedRows) {
    const list = productsByUpload.get(row.unggahanId) ?? []
    list.push({ id: row.productId, name: row.productName })
    productsByUpload.set(row.unggahanId, list)
  }

  const cartedByUpload = new Map<string, Set<string>>()
  for (const row of cartedRows) {
    const set = cartedByUpload.get(row.unggahanId) ?? new Set<string>()
    set.add(row.productId)
    cartedByUpload.set(row.unggahanId, set)
  }

  const latestJobByUpload = new Map<string, typeof tiktokCartJobs.$inferSelect>()
  for (const row of jobRows) {
    if (row.status === 'canceled') continue
    if (!latestJobByUpload.has(row.unggahanId)) {
      latestJobByUpload.set(row.unggahanId, row)
    }
  }

  const items: PendingTikTokCartItem[] = []
  for (const row of tikTokUploads) {
    if (row.accountArchivedAt !== null) continue
    const marketed = productsByUpload.get(row.unggahanId) ?? []
    if (marketed.length === 0) continue
    const cartedSet = cartedByUpload.get(row.unggahanId) ?? new Set<string>()
    if (
      cartCountIsComplete({
        productCount: marketed.length,
        cartProductIds: [...cartedSet],
        cartConfirmed: row.cartConfirmed,
      })
    ) {
      continue
    }

    const tiktokCartStatus = normalizeCartStatus(row.tiktokCartStatus)
    const deviceSlot = slotMap.get(normalizeUsername(row.accountUsername)) ?? null
    const hasPostUrl = /^https?:\/\//i.test(row.linkUpload.trim())
    const eligibility: PendingTikTokCartEligibility =
      tiktokCartStatus === 'unreviewed'
        ? 'account_unreviewed'
        : tiktokCartStatus === 'not_ready'
          ? 'account_not_ready'
          : !deviceSlot
            ? 'no_device_slot'
            : !hasPostUrl
              ? 'missing_post_url'
              : 'ready_to_schedule'

    const job = latestJobByUpload.get(row.unggahanId)
    items.push({
      unggahanId: row.unggahanId,
      contentId: row.contentId,
      contentCode: row.contentCode,
      linkUpload: row.linkUpload,
      uploadedAt: row.uploadedAt,
      daysSinceUpload: computeDaysSinceUpload(row.uploadedAt, now),
      accountId: row.accountId,
      accountUsername: row.accountUsername.replace(/^@+/, ''),
      tiktokCartStatus,
      deviceSlot,
      products: marketed.map((p) => ({ id: p.id, name: p.name, inCart: cartedSet.has(p.id) })),
      activeJob: job
        ? {
            id: job.id,
            status: job.status,
            scheduledAt: job.scheduledAt,
            failureCode: job.failureCode,
            failureMessage: job.failureMessage,
            failureScreenshotKey: job.failureScreenshotKey,
          }
        : null,
      eligibility,
    })
  }

  return items
}

export async function scheduleTikTokCartJob(
  db: DbConnection,
  input: { unggahanId: string; scheduledAt?: string },
  now = Date.now(),
): Promise<
  | { ok: true; jobId: string; scheduledAt: string; deviceName: string }
  | { ok: false; error: string; statusCode?: number }
> {
  const [upload] = await db
    .select({
      id: unggahans.id,
      workspaceId: contents.workspaceId,
      contentId: unggahans.contentId,
      platform: unggahans.platform,
      socialAccountId: unggahans.socialAccountId,
      linkUpload: unggahans.linkUpload,
      cartConfirmed: unggahans.cartConfirmed,
    })
    .from(unggahans)
    .innerJoin(contents, eq(contents.id, unggahans.contentId))
    .where(eq(unggahans.id, input.unggahanId))
    .limit(1)
  if (!upload) return { ok: false, error: 'Unggahan tidak ditemukan', statusCode: 404 }
  if (upload.platform !== 'tiktok') {
    return { ok: false, error: 'Penjadwalan keranjang susulan hanya berlaku untuk TikTok', statusCode: 400 }
  }
  if (!/^https?:\/\//i.test(upload.linkUpload.trim())) {
    return { ok: false, error: 'Link postingan TikTok wajib terisi sebelum menjadwalkan pasang keranjang', statusCode: 400 }
  }

  const [account] = await db
    .select()
    .from(accounts)
    .where(eq(accounts.id, upload.socialAccountId))
    .limit(1)
  if (!account || account.archivedAt !== null) {
    return { ok: false, error: 'Akun TikTok sudah diarsipkan atau tidak ditemukan', statusCode: 400 }
  }
  const cartStatus = normalizeCartStatus(account.tiktokCartStatus)
  if (cartStatus !== 'ready') {
    return {
      ok: false,
      error: `Akun @${account.username.replace(/^@+/, '')} belum berstatus Siap Keranjang — review dulu di halaman Account`,
      statusCode: 400,
    }
  }

  const marketed = await db
    .select({ productId: unggahanProducts.productId })
    .from(unggahanProducts)
    .where(eq(unggahanProducts.unggahanId, upload.id))
  if (marketed.length === 0) {
    return { ok: false, error: 'Unggahan ini tidak memiliki produk untuk dimasukkan ke keranjang', statusCode: 400 }
  }
  const carted = await db
    .select({ productId: unggahanCartProducts.productId })
    .from(unggahanCartProducts)
    .where(eq(unggahanCartProducts.unggahanId, upload.id))
  if (
    cartCountIsComplete({
      productCount: marketed.length,
      cartProductIds: carted.map((c) => c.productId),
      cartConfirmed: upload.cartConfirmed,
    })
  ) {
    return { ok: false, error: 'Semua produk pada unggahan ini sudah terpasang di keranjang', statusCode: 409 }
  }

  const deviceSlot = (await getAccountDeviceSlotMap(db)).get(normalizeUsername(account.username)) ?? null
  if (!deviceSlot) {
    return {
      ok: false,
      error: `Akun @${account.username.replace(/^@+/, '')} belum terpasang pada slot HP di Koneksi perangkat`,
      statusCode: 400,
    }
  }

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`mobile-schedule-device:${deviceSlot.deviceId}`}))`,
    )

    const existingActive = await tx
      .select()
      .from(tiktokCartJobs)
      .where(
        and(
          eq(tiktokCartJobs.unggahanId, upload.id),
          inArray(tiktokCartJobs.status, ['running', 'unknown']),
        ),
      )
      .limit(1)
    if (existingActive.length > 0) {
      return {
        ok: false as const,
        error: 'Job pasang keranjang sedang berjalan atau menunggu pengecekan di HP',
        statusCode: 409,
      }
    }

    const existingScheduled = await tx
      .select({ id: tiktokCartJobs.id })
      .from(tiktokCartJobs)
      .where(and(eq(tiktokCartJobs.unggahanId, upload.id), eq(tiktokCartJobs.status, 'scheduled')))
      .limit(1)
    const ignoreQueueId = existingScheduled[0] ? `cart:${existingScheduled[0].id}` : undefined

    const activeEntries = await listActiveDeviceScheduleEntries(tx, deviceSlot.deviceId)
    const targetScheduledAt = input.scheduledAt
      ? normalizeFutureScheduledAt(input.scheduledAt, now)
      : findNextAvailableDeviceSlot(activeEntries, account.username, {
          afterMs: now,
          currentQueueId: ignoreQueueId,
        })
    if (!targetScheduledAt) {
      return { ok: false as const, error: 'Jadwal wajib berupa waktu WIB masa depan yang valid', statusCode: 400 }
    }

    const conflict = findConflictingDeviceEntry(targetScheduledAt, activeEntries, ignoreQueueId, {
      currentUsername: account.username,
    })
    if (conflict) {
      const startWib = wibClockFormatter.format(new Date(conflict.scheduledAt))
      const endWib = wibClockFormatter.format(
        new Date(Date.parse(conflict.scheduledAt) + DEVICE_ACCOUNT_BLOCK_MINUTES * 60_000),
      )
      const sameIdentity =
        normalizeUsername(conflict.accountUsername) === normalizeUsername(account.username)
      return {
        ok: false as const,
        error: sameIdentity
          ? `Jadwal bentrok di ${deviceSlot.deviceName} dengan ${conflict.platform} (${startWib} WIB) — beri jeda minimal 15 menit`
          : `Blok 1 jam di ${deviceSlot.deviceName} (${startWib}–${endWib} WIB) sedang dikunci @${conflict.accountUsername.replace(/^@+/, '')} — pilih jam di luar blok tersebut`,
        statusCode: 409,
      }
    }

    const nowIso = new Date(now).toISOString()
    if (existingScheduled[0]) {
      await tx
        .update(tiktokCartJobs)
        .set({
          deviceId: deviceSlot.deviceId,
          scheduledAt: targetScheduledAt,
          failureCode: null,
          failureMessage: null,
          updatedAt: nowIso,
        })
        .where(eq(tiktokCartJobs.id, existingScheduled[0].id))
      return {
        ok: true as const,
        jobId: existingScheduled[0].id,
        scheduledAt: targetScheduledAt,
        deviceName: deviceSlot.deviceName,
      }
    }

    const jobId = nanoid()
    await tx.insert(tiktokCartJobs).values({
      id: jobId,
      workspaceId: upload.workspaceId ?? null,
      unggahanId: upload.id,
      contentId: upload.contentId,
      accountId: account.id,
      deviceId: deviceSlot.deviceId,
      scheduledAt: targetScheduledAt,
      status: 'scheduled',
      attemptNumber: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    return {
      ok: true as const,
      jobId,
      scheduledAt: targetScheduledAt,
      deviceName: deviceSlot.deviceName,
    }
  })
}

export async function cancelTikTokCartJob(
  db: DbConnection,
  jobId: string,
): Promise<{ ok: true } | { ok: false; error: string; statusCode: number }> {
  const [job] = await db
    .select({ id: tiktokCartJobs.id, status: tiktokCartJobs.status })
    .from(tiktokCartJobs)
    .where(eq(tiktokCartJobs.id, jobId))
    .limit(1)
  if (!job) return { ok: false, error: 'Jadwal pasang keranjang tidak ditemukan', statusCode: 404 }
  if (job.status !== 'scheduled') {
    return { ok: false, error: 'Hanya jadwal yang belum berjalan yang dapat dibatalkan', statusCode: 409 }
  }
  await db
    .update(tiktokCartJobs)
    .set({ status: 'canceled', updatedAt: new Date().toISOString() })
    .where(eq(tiktokCartJobs.id, job.id))
  return { ok: true }
}
