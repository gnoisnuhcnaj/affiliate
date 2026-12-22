import 'server-only'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts, autoScheduleQueue, autoScheduleStages, contents, unggahans } from '@/db/schema'
import { buildOverviewCoverage, OVERVIEW_COVERAGE_PLATFORMS, type CoverageAccount, type CoverageContent, type CoverageQueueWithStage, type CoverageUpload, type OverviewCoverage } from './overview-coverage'

export async function getOverviewCoverage(db: DbConnection): Promise<OverviewCoverage> {
  const [contentRows, accountRows, uploadRows, queueRows, mainStages] = await Promise.all([
    db.select({ id: contents.id, contentCode: contents.contentCode, accountUsername: contents.accountUsername }).from(contents),
    db.select({ platform: accounts.platform, username: accounts.username, groupName: accounts.groupName }).from(accounts).where(isNull(accounts.archivedAt)),
    db.select({ contentId: unggahans.contentId, platform: unggahans.platform }).from(unggahans),
    db
      .select({ id: autoScheduleQueue.id, contentId: autoScheduleQueue.contentId, platform: autoScheduleQueue.platform, status: autoScheduleQueue.status })
      .from(autoScheduleQueue)
      .where(inArray(autoScheduleQueue.platform, OVERVIEW_COVERAGE_PLATFORMS)),
    db
      .select({ queueId: autoScheduleStages.queueId, status: autoScheduleStages.status })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .where(and(inArray(autoScheduleQueue.platform, OVERVIEW_COVERAGE_PLATFORMS), eq(autoScheduleStages.kind, 'main'))),
  ])

  const mainStatusByQueue = new Map(mainStages.map((stage) => [stage.queueId, stage.status]))
  const queues: CoverageQueueWithStage[] = queueRows.map((queue) => ({
    ...queue,
    mainStageStatus: mainStatusByQueue.get(queue.id) ?? null,
  }))

  return buildOverviewCoverage({
    contents: contentRows satisfies CoverageContent[],
    accounts: accountRows satisfies CoverageAccount[],
    uploads: uploadRows satisfies CoverageUpload[],
    queues,
  })
}
