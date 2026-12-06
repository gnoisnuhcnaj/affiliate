import 'server-only'
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  activityLog,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  creatorSpaceSubmissionRevisions,
  creatorSpaceSubmissions,
  devicePlatformAccountSlots,
  mobileDeviceExecutionLogs,
  postings,
  tasks,
  tiktokCartJobs,
  unggahanCartProducts,
  unggahanProducts,
  unggahans,
  workspaceBridges,
  workspaceDevices,
  SOCIAL_PLATFORMS,
} from '@/db/schema'
import { startOfTodayIso } from './day-window'
import { isDeviceSlotLive } from './device-slot-types'
import { isAgentOnline } from './heartbeat'
import { deriveOverviewPermissions, getOverviewPeriod, overviewPeriodDates, type OverviewData, type OverviewMember, type OverviewMobileFarm, type OverviewRange } from './overview'
import { getOverviewCoverage } from './overview-coverage-server'

const PLATFORM_LABELS: Record<(typeof SOCIAL_PLATFORMS)[number], string> = {
  threads: 'Threads',
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  shopee: 'Shopee',
}

const CONTENT_DATE = (uploadedAt: typeof contents.uploadedAt) => uploadedAtWibDay(uploadedAt)
const UPLOADED_DATE = (uploadedAt: typeof unggahans.uploadedAt) => uploadedAtWibDay(uploadedAt)

function uploadedAtWibDay(value: typeof contents.uploadedAt | typeof unggahans.uploadedAt) {
  return sql<string>`case
    when ${value} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then ${value}::date
    when ${value} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' then (${value}::timestamptz at time zone 'Asia/Jakarta')::date
    else null
  end`
}

function periodTimestampFilter(
  value: typeof contents.uploadedAt | typeof unggahans.uploadedAt,
  day: ReturnType<typeof uploadedAtWibDay>,
  startDate: string,
  endDate: string,
  now: Date,
) {
  return and(
    gte(day, sql`${startDate}::date`),
    lte(day, sql`${endDate}::date`),
    or(
      sql`${value} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`,
      and(
        sql`${value} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'`,
        sql`${value}::timestamptz <= ${now.toISOString()}::timestamptz`,
      ),
    ),
  )
}

function asCount(value: number | string | null | undefined): number {
  return Number(value ?? 0)
}

async function getContentData(db: DbConnection, period: ReturnType<typeof getOverviewPeriod>, now: Date) {
  const day = CONTENT_DATE(contents.uploadedAt)
  const [row] = await db
    .select({ newCount: sql<number>`count(*)` })
    .from(contents)
    .where(periodTimestampFilter(contents.uploadedAt, day, period.startDate, period.endDate, now))
  return { newCount: asCount(row?.newCount) }
}

async function getCreatorSpaceData(db: DbConnection, creatorLibrary: boolean) {
  const [needReview, approvedUnpaid, approvedUnlinked, oldest] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(creatorSpaceSubmissions).where(eq(creatorSpaceSubmissions.status, 'need_review')),
    db
      .select({ count: sql<number>`count(*)` })
      .from(creatorSpaceSubmissions)
      .where(and(eq(creatorSpaceSubmissions.status, 'approved'), isNull(creatorSpaceSubmissions.paidAt))),
    creatorLibrary
      ? db
          .select({ count: sql<number>`count(*)` })
          .from(creatorSpaceSubmissions)
          .where(and(eq(creatorSpaceSubmissions.status, 'approved'), isNull(creatorSpaceSubmissions.linkedContentId)))
      : Promise.resolve(undefined),
    db
      .select({ submittedAt: creatorSpaceSubmissionRevisions.submittedAt })
      .from(creatorSpaceSubmissions)
      .innerJoin(
        creatorSpaceSubmissionRevisions,
        and(
          eq(creatorSpaceSubmissionRevisions.submissionId, creatorSpaceSubmissions.id),
          eq(creatorSpaceSubmissionRevisions.sequence, creatorSpaceSubmissions.latestSequence),
        ),
      )
      .where(eq(creatorSpaceSubmissions.status, 'need_review'))
      .orderBy(asc(creatorSpaceSubmissionRevisions.submittedAt), asc(creatorSpaceSubmissions.id))
      .limit(1),
  ])
  return {
    needReviewCount: asCount(needReview[0]?.count),
    oldestNeedReviewSubmittedAt: oldest[0]?.submittedAt ?? null,
    approvedUnpaidCount: asCount(approvedUnpaid[0]?.count),
    ...(approvedUnlinked ? { approvedUnlinkedCount: asCount(approvedUnlinked[0]?.count) } : {}),
  }
}

async function getUploadsData(
  db: DbConnection,
  period: ReturnType<typeof getOverviewPeriod>,
  permissions: ReturnType<typeof deriveOverviewPermissions>,
  now: Date,
) {
  const day = UPLOADED_DATE(unggahans.uploadedAt)
  const dateFilter = periodTimestampFilter(unggahans.uploadedAt, day, period.startDate, period.endDate, now)
  const incompleteTikTokCarts = db
    .select({ unggahanId: unggahans.id })
    .from(unggahans)
    .innerJoin(unggahanProducts, eq(unggahanProducts.unggahanId, unggahans.id))
    .leftJoin(
      unggahanCartProducts,
      and(
        eq(unggahanCartProducts.unggahanId, unggahanProducts.unggahanId),
        eq(unggahanCartProducts.productId, unggahanProducts.productId),
      ),
    )
    .where(and(eq(unggahans.platform, 'tiktok'), or(isNull(unggahans.cartConfirmed), eq(unggahans.cartConfirmed, false))))
    .groupBy(unggahans.id)
    .having(sql`count(distinct ${unggahanCartProducts.productId}) < count(distinct ${unggahanProducts.productId})`)
    .as('incomplete_tiktok_carts')

  const [totals, byDay, platforms, incompleteTikTokCartCount, publicationIssues] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)`, uniqueContentCount: sql<number>`count(distinct ${unggahans.contentId})` })
      .from(unggahans)
      .where(dateFilter),
    db
      .select({ date: sql<string>`${day}::text`, count: sql<number>`count(*)` })
      .from(unggahans)
      .where(dateFilter)
      .groupBy(day)
      .orderBy(day),
    db
      .select({ platform: unggahans.platform, count: sql<number>`count(*)` })
      .from(unggahans)
      .where(dateFilter)
      .groupBy(unggahans.platform)
      .orderBy(unggahans.platform),
    db.select({ count: sql<number>`count(*)` }).from(incompleteTikTokCarts),
    permissions.content
      ? getPublicationIssues(db)
      : Promise.resolve(undefined),
  ])

  const countsByDate = new Map(byDay.map((row) => [String(row.date).slice(0, 10), asCount(row.count)]))
  const knownPlatforms = new Set<string>(SOCIAL_PLATFORMS)
  const dbPlatformCounts = new Map(platforms.map((row) => [row.platform, asCount(row.count)]))
  const byPlatform = [...new Set([...SOCIAL_PLATFORMS, ...platforms.map((row) => row.platform)])].map((platform) => ({
    platform,
    label: knownPlatforms.has(platform) ? PLATFORM_LABELS[platform as keyof typeof PLATFORM_LABELS] : platform,
    count: dbPlatformCounts.get(platform) ?? 0,
    known: knownPlatforms.has(platform),
  }))

  const cartCount = asCount(incompleteTikTokCartCount[0]?.count)

  return {
    count: asCount(totals[0]?.count),
    uniqueContentCount: asCount(totals[0]?.uniqueContentCount),
    daily: overviewPeriodDates(period).map((date) => ({ date, count: countsByDate.get(date) ?? 0 })),
    byPlatform,
    ...(publicationIssues ? { publicationIssues } : {}),
    incompleteTikTokCartCount: cartCount,
  }
}

async function getPublicationIssues(db: DbConnection) {
  const applicableStage = or(
    and(eq(autoScheduleQueue.platform, 'threads'), eq(autoScheduleStages.kind, 'main')),
    and(eq(autoScheduleQueue.platform, 'facebook'), inArray(autoScheduleStages.kind, ['main', 'comment'])),
    and(eq(autoScheduleQueue.platform, 'shopee'), eq(autoScheduleStages.kind, 'main')),
    and(eq(autoScheduleQueue.platform, 'tiktok'), eq(autoScheduleStages.kind, 'main')),
    and(eq(autoScheduleQueue.platform, 'instagram'), eq(autoScheduleStages.kind, 'main')),
  )
  const targets = db
    .select({
      contentId: autoScheduleQueue.contentId,
      platform: autoScheduleQueue.platform,
      hasFailed: sql<boolean>`bool_or(${autoScheduleStages.status} = 'failed')`.as('has_failed'),
      hasUnknown: sql<boolean>`bool_or(${autoScheduleStages.status} = 'unknown')`.as('has_unknown'),
      firstCreatedAt: sql<string>`min(${autoScheduleQueue.createdAt})`.as('first_created_at'),
      firstQueueId: sql<string>`min(${autoScheduleQueue.id})`.as('first_queue_id'),
    })
    .from(autoScheduleQueue)
    .innerJoin(autoScheduleStages, eq(autoScheduleStages.queueId, autoScheduleQueue.id))
    .where(and(applicableStage, or(eq(autoScheduleStages.status, 'failed'), eq(autoScheduleStages.status, 'unknown'))))
    .groupBy(autoScheduleQueue.contentId, autoScheduleQueue.platform)
    .as('publication_issue_targets')

  const [summary, first] = await Promise.all([
    db.select({
      failedCount: sql<number>`count(*) filter (where ${targets.hasFailed} and not ${targets.hasUnknown})`.as('failed_count'),
      unknownCount: sql<number>`count(*) filter (where ${targets.hasUnknown})`.as('unknown_count'),
    }).from(targets),
    db
      .select({ contentId: targets.contentId })
      .from(targets)
      .orderBy(asc(targets.firstCreatedAt), asc(targets.firstQueueId))
      .limit(1),
  ])
  return {
    failedCount: asCount(summary[0]?.failedCount),
    unknownCount: asCount(summary[0]?.unknownCount),
    firstContentId: first[0]?.contentId ?? null,
  }
}

async function getAccountData(db: DbConnection) {
  const [row] = await db
    .select({
      connectedCount: sql<number>`count(*) filter (where ${accounts.postnifyStatus} = 'connected')`,
      disconnectedCount: sql<number>`count(*) filter (where ${accounts.postnifyStatus} = 'broken')`,
      wrongAccountCount: sql<number>`count(*) filter (where ${accounts.postnifyStatus} = 'mismatch')`,
      uncheckedCount: sql<number>`count(*) filter (where ${accounts.postnifyStatus} not in ('connected', 'broken', 'mismatch') or ${accounts.postnifyStatus} is null)`,
      oldestCheckedAt: sql<string | null>`min(${accounts.postnifyCheckedAt})`,
    })
    .from(accounts)
    .where(isNull(accounts.archivedAt))
  return {
    connections: {
      connectedCount: asCount(row?.connectedCount),
      disconnectedCount: asCount(row?.disconnectedCount),
      wrongAccountCount: asCount(row?.wrongAccountCount),
      uncheckedCount: asCount(row?.uncheckedCount),
      oldestCheckedAt: row?.oldestCheckedAt ?? null,
    },
  }
}

async function getAgentData(db: DbConnection, now: Date) {
  const [todayComments, pending, failed, heartbeat] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(postings)
      .where(and(gte(postings.postedAt, startOfTodayIso(now)), lte(postings.postedAt, now.toISOString()))),
    db.select({ count: sql<number>`count(*)` }).from(tasks).where(eq(tasks.status, 'pending')),
    db.select({ count: sql<number>`count(*)` }).from(tasks).where(eq(tasks.status, 'failed')),
    db
      .select({ createdAt: activityLog.createdAt })
      .from(activityLog)
      .where(and(eq(activityLog.event, 'heartbeat'), lte(activityLog.createdAt, now.toISOString())))
      .orderBy(desc(activityLog.createdAt))
      .limit(1),
  ])
  const lastHeartbeatAt = heartbeat[0]?.createdAt ?? null
  return {
    commentsToday: asCount(todayComments[0]?.count),
    pendingTasks: asCount(pending[0]?.count),
    failedTasks: asCount(failed[0]?.count),
    lastHeartbeatAt,
    heartbeatRecent: isAgentOnline(lastHeartbeatAt, now),
  }
}

async function getMobileFarmData(db: DbConnection, now: Date): Promise<OverviewMobileFarm> {
  const todayStart = startOfTodayIso(now)
  const nowIso = now.toISOString()

  const readyToCartSubquery = db
    .select({ unggahanId: unggahans.id })
    .from(unggahans)
    .innerJoin(accounts, eq(accounts.id, unggahans.socialAccountId))
    .innerJoin(unggahanProducts, eq(unggahanProducts.unggahanId, unggahans.id))
    .leftJoin(
      unggahanCartProducts,
      and(
        eq(unggahanCartProducts.unggahanId, unggahanProducts.unggahanId),
        eq(unggahanCartProducts.productId, unggahanProducts.productId),
      ),
    )
    .where(
      and(
        eq(unggahans.platform, 'tiktok'),
        isNull(accounts.archivedAt),
        eq(accounts.tiktokCartStatus, 'ready'),
        or(isNull(unggahans.cartConfirmed), eq(unggahans.cartConfirmed, false)),
      ),
    )
    .groupBy(unggahans.id)
    .having(sql`count(distinct ${unggahanCartProducts.productId}) < count(distinct ${unggahanProducts.productId})`)
    .as('ready_tiktok_carts')

  const [deviceRows, upcomingStages, upcomingCarts, todayLogs, readyCartRows, platformSlotRows] = await Promise.all([
    db
      .select({
        id: workspaceDevices.id,
        state: workspaceDevices.state,
        lastSeenAt: workspaceDevices.lastSeenAt,
      })
      .from(workspaceDevices)
      .innerJoin(
        workspaceBridges,
        and(
          eq(workspaceBridges.id, workspaceDevices.bridgeId),
          eq(workspaceBridges.workspaceId, workspaceDevices.workspaceId),
        ),
      )
      .where(isNull(workspaceBridges.revokedAt)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(autoScheduleStages)
      .where(
        and(
          eq(autoScheduleStages.providerId, 'mobile-mcp'),
          eq(autoScheduleStages.kind, 'main'),
          eq(autoScheduleStages.status, 'progress'),
        ),
      ),
    db
      .select({ count: sql<number>`count(*)` })
      .from(tiktokCartJobs)
      .where(eq(tiktokCartJobs.status, 'scheduled')),
    db
      .select({
        completedCount: sql<number>`count(*) filter (where ${mobileDeviceExecutionLogs.outcome} in ('published', 'cart_attached'))`,
        issuesCount: sql<number>`count(*) filter (where ${mobileDeviceExecutionLogs.outcome} in ('failed', 'uncertain', 'missed'))`,
      })
      .from(mobileDeviceExecutionLogs)
      .where(
        and(
          gte(mobileDeviceExecutionLogs.finishedAt, todayStart),
          lte(mobileDeviceExecutionLogs.finishedAt, nowIso),
        ),
      ),
    db.select({ count: sql<number>`count(*)` }).from(readyToCartSubquery),
    db
      .select({
        deviceId: devicePlatformAccountSlots.deviceId,
        sessionStatus: devicePlatformAccountSlots.sessionStatus,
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
      .where(and(isNull(accounts.archivedAt), isNull(workspaceBridges.revokedAt))),
  ])

  const nowMs = now.getTime()
  const brokenStatuses = new Set(['logged_out', 'app_missing', 'mismatch'])
  const attentionStatuses = new Set(['logged_out', 'app_missing', 'mismatch', 'error'])
  let brokenAccountSlotsCount = 0
  const devicesWithSessionAttention = new Set<string>()
  for (const slot of platformSlotRows) {
    if (brokenStatuses.has(slot.sessionStatus)) brokenAccountSlotsCount += 1
    if (attentionStatuses.has(slot.sessionStatus)) devicesWithSessionAttention.add(slot.deviceId)
  }

  let onlineDevicesCount = 0
  let devicesNeedingAttentionCount = 0
  for (const d of deviceRows) {
    const live = isDeviceSlotLive({ deviceState: d.state, deviceLastSeenAt: d.lastSeenAt }, nowMs)
    if (live) onlineDevicesCount += 1
    if (!live || devicesWithSessionAttention.has(d.id)) {
      devicesNeedingAttentionCount += 1
    }
  }

  return {
    onlineDevicesCount,
    totalDevicesCount: deviceRows.length,
    scheduledUpcomingCount: asCount(upcomingStages[0]?.count) + asCount(upcomingCarts[0]?.count),
    completedTodayCount: asCount(todayLogs[0]?.completedCount),
    issuesTodayCount: asCount(todayLogs[0]?.issuesCount),
    readyToCartCount: asCount(readyCartRows[0]?.count),
    brokenAccountSlotsCount,
    devicesNeedingAttentionCount,
  }
}

export async function getOverviewData(
  db: DbConnection,
  member: OverviewMember,
  range: OverviewRange,
  now: Date = new Date(),
): Promise<OverviewData> {
  const period = getOverviewPeriod(range, now)
  const permissions = deriveOverviewPermissions(member)
  const showMobileFarm = permissions.content || permissions.accounts || permissions.uploaded
  const [content, uploads, creatorSpace, accountData, agent, coverage, mobileFarm] = await Promise.all([
    permissions.content ? getContentData(db, period, now) : Promise.resolve(undefined),
    permissions.uploaded ? getUploadsData(db, period, permissions, now) : Promise.resolve(undefined),
    permissions.creatorSpace ? getCreatorSpaceData(db, permissions.creatorLibrary) : Promise.resolve(undefined),
    permissions.accounts ? getAccountData(db) : Promise.resolve(undefined),
    permissions.autoComment ? getAgentData(db, now) : Promise.resolve(undefined),
    permissions.content && permissions.uploaded ? getOverviewCoverage(db) : Promise.resolve(undefined),
    showMobileFarm ? getMobileFarmData(db, now) : Promise.resolve(undefined),
  ])

  return {
    generatedAt: now.toISOString(),
    period,
    permissions,
    ...(content ? { content } : {}),
    ...(uploads ? { uploads } : {}),
    ...(creatorSpace ? { creatorSpace } : {}),
    ...(accountData ? { accounts: accountData } : {}),
    ...(agent ? { agent } : {}),
    ...(coverage ? { coverage } : {}),
    ...(mobileFarm ? { mobileFarm } : {}),
  }
}
