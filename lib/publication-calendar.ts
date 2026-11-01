import { and, eq, gte, inArray, isNotNull, isNull, lt } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoScheduleQueue,
  autoScheduleStages,
  contentSlides,
  contents,
} from '@/db/schema'
import { mediaKindFor, mediaProxyUrl } from './photos'
import { publicationCalendarMonthRange, type PublicationCalendarResponse } from './publication-scheduling'

export type {
  PublicationCalendarAccount,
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
    .select({ id: accounts.id, username: accounts.username, platform: accounts.platform, providerId: accounts.automateTool, integrationId: accounts.postnifyIntegrationId, connectionId: accounts.bufferConnectionId })
    .from(accounts)
    .where(eq(accounts.id, target.accountId))
    .limit(1)
  if (!account) return null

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
    account: { id: account.id, username: account.username, platform: account.platform },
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
