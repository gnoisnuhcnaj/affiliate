import { and, eq, gte, inArray, isNotNull, isNull, lt, ne, or } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoScheduleQueue,
  autoScheduleStages,
  contentSlides,
  contents,
  tiktokCartJobs,
} from '@/db/schema'
import { accountIdentityKey } from './auto-schedule'
import { mediaKindFor, mediaProxyUrl } from './photos'
import { usesMobileMcpForRow } from './publication-dispatch'
import {
  publicationCalendarMonthRange,
  type DeviceCalendarBusyEntry,
  type PublicationCalendarResponse,
} from './publication-scheduling'
import { getAccountDeviceSlotMap, lookupDeviceSlot } from './workspaces/device-account-slots'

export type {
  DeviceCalendarBusyEntry,
  PublicationCalendarAccount,
  PublicationCalendarDevice,
  PublicationCalendarEntry,
  PublicationCalendarResponse,
} from './publication-scheduling'

export async function getPublicationCalendar(
  db: DbConnection,
  queueId: string,
  month: string,
): Promise<PublicationCalendarResponse | null> {
  const range = publicationCalendarMonthRange(month)
  if (!range) return null
  const [target] = await db
    .select({ id: autoScheduleQueue.id, accountId: autoScheduleQueue.accountId, platform: autoScheduleQueue.platform })
    .from(autoScheduleQueue)
    .where(eq(autoScheduleQueue.id, queueId))
    .limit(1)
  if (!target) return null

  const [account] = await db
    .select({
      id: accounts.id,
      username: accounts.username,
      groupName: accounts.groupName,
      platform: accounts.platform,
      providerId: accounts.automateTool,
      integrationId: accounts.postnifyIntegrationId,
      connectionId: accounts.bufferConnectionId,
      connectionStatus: accounts.postnifyStatus,
    })
    .from(accounts)
    .where(eq(accounts.id, target.accountId))
    .limit(1)
  if (!account) return null

  const deviceSlot = lookupDeviceSlot(await getAccountDeviceSlotMap(db), {
    id: account.id,
    platform: target.platform,
    username: account.username,
  })
  const isMobile = Boolean(
    deviceSlot &&
      usesMobileMcpForRow({
        platform: target.platform,
        providerId: account.providerId,
        integrationId: account.integrationId,
        connectionStatus: account.connectionStatus,
        deviceSlot,
      }),
  )

  if (!isMobile || !deviceSlot) {
    const rows = await db
      .select({
        queueId: autoScheduleQueue.id,
        contentId: contents.id,
        contentCode: contents.contentCode,
        filename: contents.filename,
        slideFilename: contentSlides.filename,
        scheduledAt: autoScheduleStages.scheduledAt,
        status: autoScheduleStages.status,
        stageProvider: autoScheduleStages.providerId,
        stageAccountId: autoScheduleStages.providerAccountId,
        stageConnectionId: autoScheduleStages.bufferConnectionId,
      })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
      .leftJoin(contentSlides, and(eq(contentSlides.contentId, contents.id), eq(contentSlides.position, 2)))
      .where(and(
        eq(autoScheduleQueue.accountId, target.accountId),
        eq(autoScheduleQueue.platform, target.platform),
        eq(autoScheduleStages.kind, 'main'),
        inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown', 'completed', 'failed']),
        isNotNull(autoScheduleStages.scheduledAt),
        gte(autoScheduleStages.scheduledAt, range.start),
        lt(autoScheduleStages.scheduledAt, range.end),
        eq(autoScheduleStages.providerId, account.providerId),
        eq(autoScheduleStages.providerAccountId, account.integrationId ?? ''),
        ...(account.providerId === 'buffer' ? [eq(autoScheduleStages.bufferConnectionId, account.connectionId ?? '')] : [isNull(autoScheduleStages.bufferConnectionId)]),
      ))
      .orderBy(autoScheduleStages.scheduledAt)

    return {
      account: { id: account.id, username: account.username, identity: accountIdentityKey(account), platform: account.platform },
      entries: rows.map((row) => {
        const cover = row.filename && mediaKindFor(row.filename) === 'photo' ? row.filename : row.slideFilename && mediaKindFor(row.slideFilename) === 'photo' ? row.slideFilename : null
        return {
          queueId: row.queueId,
          contentId: row.contentId,
          contentCode: row.contentCode,
          scheduledAt: row.scheduledAt!,
          status: row.status,
          thumbnailUrl: cover ? mediaProxyUrl(cover) : null,
        }
      }),
    }
  }

  const [ownRows, busyRows, cartRows] = await Promise.all([
    db
      .select({
        queueId: autoScheduleQueue.id,
        contentId: contents.id,
        contentCode: contents.contentCode,
        filename: contents.filename,
        slideFilename: contentSlides.filename,
        scheduledAt: autoScheduleStages.scheduledAt,
        status: autoScheduleStages.status,
      })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
      .leftJoin(contentSlides, and(eq(contentSlides.contentId, contents.id), eq(contentSlides.position, 2)))
      .where(and(
        eq(autoScheduleQueue.accountId, target.accountId),
        eq(autoScheduleQueue.platform, target.platform),
        eq(autoScheduleStages.kind, 'main'),
        inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown', 'completed', 'failed']),
        isNotNull(autoScheduleStages.scheduledAt),
        gte(autoScheduleStages.scheduledAt, range.start),
        lt(autoScheduleStages.scheduledAt, range.end),
        eq(autoScheduleStages.providerId, 'mobile-mcp'),
        eq(autoScheduleStages.providerAccountId, deviceSlot.deviceId),
      ))
      .orderBy(autoScheduleStages.scheduledAt),
    db
      .select({
        queueId: autoScheduleQueue.id,
        contentId: contents.id,
        contentCode: contents.contentCode,
        accountId: accounts.id,
        accountUsername: accounts.username,
        accountGroupName: accounts.groupName,
        platform: autoScheduleQueue.platform,
        scheduledAt: autoScheduleStages.scheduledAt,
        status: autoScheduleStages.status,
      })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
      .innerJoin(accounts, eq(accounts.id, autoScheduleQueue.accountId))
      .where(and(
        ne(autoScheduleQueue.id, target.id),
        or(ne(autoScheduleQueue.accountId, target.accountId), ne(autoScheduleQueue.platform, target.platform)),
        eq(autoScheduleStages.kind, 'main'),
        inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown']),
        isNotNull(autoScheduleStages.scheduledAt),
        gte(autoScheduleStages.scheduledAt, range.start),
        lt(autoScheduleStages.scheduledAt, range.end),
        eq(autoScheduleStages.providerId, 'mobile-mcp'),
        eq(autoScheduleStages.providerAccountId, deviceSlot.deviceId),
      ))
      .orderBy(autoScheduleStages.scheduledAt),
    db
      .select({
        jobId: tiktokCartJobs.id,
        contentId: tiktokCartJobs.contentId,
        contentCode: contents.contentCode,
        accountId: accounts.id,
        accountUsername: accounts.username,
        accountGroupName: accounts.groupName,
        scheduledAt: tiktokCartJobs.scheduledAt,
        status: tiktokCartJobs.status,
      })
      .from(tiktokCartJobs)
      .innerJoin(contents, eq(contents.id, tiktokCartJobs.contentId))
      .innerJoin(accounts, eq(accounts.id, tiktokCartJobs.accountId))
      .where(and(
        eq(tiktokCartJobs.deviceId, deviceSlot.deviceId),
        inArray(tiktokCartJobs.status, ['scheduled', 'running', 'unknown']),
        gte(tiktokCartJobs.scheduledAt, range.start),
        lt(tiktokCartJobs.scheduledAt, range.end),
      ))
      .orderBy(tiktokCartJobs.scheduledAt),
  ])

  const deviceBusyEntries: DeviceCalendarBusyEntry[] = [
    ...busyRows.map((row) => ({
      queueId: row.queueId,
      contentId: row.contentId,
      contentCode: row.contentCode,
      accountId: row.accountId,
      accountUsername: accountIdentityKey({ username: row.accountUsername, groupName: row.accountGroupName }),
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
      accountUsername: accountIdentityKey({ username: row.accountUsername, groupName: row.accountGroupName }),
      platform: 'tiktok',
      scheduledAt: row.scheduledAt,
      status: row.status,
      jobKind: 'tiktok_cart' as const,
    })),
  ].sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))

  return {
    account: { id: account.id, username: account.username, identity: accountIdentityKey(account), platform: account.platform },
    entries: ownRows.map((row) => {
      const cover = row.filename && mediaKindFor(row.filename) === 'photo' ? row.filename : row.slideFilename && mediaKindFor(row.slideFilename) === 'photo' ? row.slideFilename : null
      return {
        queueId: row.queueId,
        contentId: row.contentId,
        contentCode: row.contentCode,
        scheduledAt: row.scheduledAt!,
        status: row.status,
        thumbnailUrl: cover ? mediaProxyUrl(cover) : null,
      }
    }),
    device: {
      id: deviceSlot.deviceId,
      name: deviceSlot.deviceName,
      state: deviceSlot.deviceState,
      lastSeenAt: deviceSlot.deviceLastSeenAt,
      bridgeName: deviceSlot.bridgeName,
      slotNumber: deviceSlot.slotNumber,
    },
    deviceBusyEntries,
  }
}
