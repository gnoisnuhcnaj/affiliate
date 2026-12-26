import 'server-only'
import { and, eq, gte, inArray, isNotNull, isNull, lt } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts, autoScheduleQueue, autoScheduleStages, contentSlides, contents, unggahans } from '@/db/schema'
import { getIdentityCrossPostPrefs } from './account-crosspost-prefs'
import { accountIdentityKey, normalizeUsername } from './auto-schedule'
import { businessDayKey } from './day-window'
import { getBrokenDeviceSlotIssue } from './device-slot-types'
import { mediaKindFor, mediaProxyUrl } from './photos'
import { SCHEDULE_ALL_PLATFORM_ORDER } from './publication-schedule-all'
import { findNextAvailableDeviceSlot, publicationCalendarMonthRange } from './publication-scheduling'
import { REGISTER_PLATFORM_ORDER, crossPostsTo, isRegisterPlatform } from './register-publication-plan'
import type { RegisterScheduleEntry, RegisterScheduleMonth, RegisterScheduleStatus } from './register-schedule-day'
import { listActiveDeviceScheduleEntries } from './tiktok-cart-scheduling'
import { parseManualTime } from './wib-time'
import { getAccountDeviceSlotMap, lookupDeviceSlot } from './workspaces/device-account-slots'

const HOUR_MS = 60 * 60_000

interface Post {
  contentId: string
  contentCode: string | null
  platform: string
  accountName: string
  own: boolean
  at: string
  timeKnown: boolean
  status: RegisterScheduleStatus
}

/**
 * One Akun's month before its new Content exists: what is planned on the phones
 * it posts from (every Akun, since a phone serves one Akun per hour), what is
 * already live, manual uploads included, and the next hour that is really free.
 */
export async function getRegisterScheduleMonth(
  db: DbConnection,
  account: string,
  month: string,
  now = Date.now(),
): Promise<RegisterScheduleMonth | null> {
  const range = publicationCalendarMonthRange(month)
  const identity = normalizeUsername(account)
  if (!range || !identity) return null

  const active = await db
    .select({ id: accounts.id, platform: accounts.platform, username: accounts.username, groupName: accounts.groupName })
    .from(accounts)
    .where(isNull(accounts.archivedAt))
  const own = active.filter((row) => accountIdentityKey(row) === identity)
  if (own.length === 0) return null
  const ownIds = own.map((row) => row.id)

  const [slotMap, crossPost] = await Promise.all([getAccountDeviceSlotMap(db), getIdentityCrossPostPrefs(db, identity)])
  const slots = own.flatMap((row) => {
    const slot = lookupDeviceSlot(slotMap, row)
    return slot ? [{ platform: row.platform, slot }] : []
  })
  const deviceIds = [...new Set(slots.map(({ slot }) => slot.deviceId))]
  const busyByDevice = new Map(
    await Promise.all(deviceIds.map(async (id) => [id, await listActiveDeviceScheduleEntries(db, id)] as const)),
  )

  const [stages, uploads] = await Promise.all([
    db
      .select({
        queueId: autoScheduleQueue.id,
        contentId: contents.id,
        contentCode: contents.contentCode,
        platform: autoScheduleQueue.platform,
        scheduledAt: autoScheduleStages.scheduledAt,
        status: autoScheduleStages.status,
      })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
      .where(and(
        inArray(autoScheduleQueue.accountId, ownIds),
        eq(autoScheduleStages.kind, 'main'),
        inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown', 'failed']),
        isNotNull(autoScheduleStages.scheduledAt),
        gte(autoScheduleStages.scheduledAt, range.start),
        lt(autoScheduleStages.scheduledAt, range.end),
      )),
    // `uploaded_at` holds bare days and instants alike, so SQL only narrows by
    // day with a day to spare; the WIB month is checked after parsing.
    db
      .select({
        contentId: contents.id,
        contentCode: contents.contentCode,
        platform: unggahans.platform,
        uploadedAt: unggahans.uploadedAt,
      })
      .from(unggahans)
      .innerJoin(contents, eq(contents.id, unggahans.contentId))
      .where(and(
        inArray(unggahans.socialAccountId, ownIds),
        gte(unggahans.uploadedAt, range.start.slice(0, 10)),
        lt(unggahans.uploadedAt, `${businessDayKey(range.end)}T99`),
      )),
  ])

  const statusOf = (status: string): RegisterScheduleStatus =>
    status === 'failed' ? 'failed' : status === 'unknown' ? 'check' : 'scheduled'
  const inMonth = (iso: string) => iso >= range.start && iso < range.end
  const posts: Post[] = []
  const seen = new Set<string>()
  for (const entry of [...busyByDevice.values()].flat()) {
    seen.add(entry.queueId)
    if (!inMonth(entry.scheduledAt)) continue
    posts.push({
      ...entry,
      accountName: entry.accountUsername,
      own: normalizeUsername(entry.accountUsername) === identity,
      at: entry.scheduledAt,
      timeKnown: true,
      status: statusOf(entry.status),
    })
  }
  for (const stage of stages) {
    const at = stage.scheduledAt!
    // A failure only matters as history; it does not hold a future hour.
    if (seen.has(stage.queueId) || (stage.status === 'failed' && Date.parse(at) >= now)) continue
    posts.push({ ...stage, accountName: account, own: true, at, timeKnown: true, status: statusOf(stage.status) })
  }
  for (const upload of uploads) {
    const time = parseManualTime(upload.uploadedAt)
    if (!time || !inMonth(time.iso)) continue
    posts.push({ ...upload, accountName: account, own: true, at: time.iso, timeKnown: time.precision === 'instant', status: 'published' })
  }

  const contentIds = [...new Set(posts.map((post) => post.contentId))]
  const covers = contentIds.length === 0 ? [] : await db
    .select({ id: contents.id, filename: contents.filename, slide: contentSlides.filename })
    .from(contents)
    .leftJoin(contentSlides, and(eq(contentSlides.contentId, contents.id), eq(contentSlides.position, 2)))
    .where(inArray(contents.id, contentIds))
  const thumbnails = new Map(covers.map((row) => {
    const cover = [row.filename, row.slide].find((key) => key && mediaKindFor(key) === 'photo')
    return [row.id, cover ? mediaProxyUrl(cover) : null] as const
  }))

  // One line per Content, hour and state: that is how the hour is occupied.
  const entries = new Map<string, RegisterScheduleEntry>()
  for (const post of posts) {
    if (!isRegisterPlatform(post.platform)) continue
    const id = [post.contentId, post.accountName, post.status, post.timeKnown ? Math.floor(Date.parse(post.at) / HOUR_MS) : businessDayKey(post.at)].join('|')
    const existing = entries.get(id)
    if (!existing) {
      entries.set(id, {
        id,
        contentCode: post.contentCode ?? 'Tanpa ID',
        thumbnailUrl: thumbnails.get(post.contentId) ?? null,
        accountName: post.accountName,
        own: post.own,
        at: post.at,
        timeKnown: post.timeKnown,
        status: post.status,
        platforms: [post.platform],
      })
      continue
    }
    if (!existing.platforms.includes(post.platform)) existing.platforms.push(post.platform)
    if (post.at < existing.at) existing.at = post.at
  }
  for (const entry of entries.values()) {
    entry.platforms.sort((a, b) => REGISTER_PLATFORM_ORDER.indexOf(a) - REGISTER_PLATFORM_ORDER.indexOf(b))
  }

  const hasInstagram = own.some((row) => row.platform === 'instagram')
  const subSlots = SCHEDULE_ALL_PLATFORM_ORDER.flatMap((platform) => {
    const target = slots.find((entry) => entry.platform === platform)
    if (!target || getBrokenDeviceSlotIssue(target.slot, platform) || (hasInstagram && crossPostsTo(crossPost, platform))) return []
    return [busyByDevice.get(target.slot.deviceId) ?? []]
  })
  return {
    deviceName: [...new Set(slots.map(({ slot }) => slot.deviceName))].join(', ') || null,
    nextSlot: findNextAvailableDeviceSlot(subSlots[0] ?? [], identity, {
      afterMs: now,
      requireFullHourBlock: true,
      subSlotCount: 1,
      ...(subSlots.length > 0 ? { entriesBySubSlot: subSlots } : {}),
    }),
    entries: [...entries.values()].sort((a, b) => a.at.localeCompare(b.at)),
  }
}
