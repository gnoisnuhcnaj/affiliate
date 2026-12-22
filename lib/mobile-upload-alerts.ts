import 'server-only'
import { desc, eq, inArray } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  tiktokCartJobs,
  workspaceDevices,
} from '@/db/schema'
import {
  buildFailureAlertKey,
  type UploadFailureAlertItem,
  type UploadFailureAlertsPayload,
} from './mobile-upload-alert-types'

/**
 * List currently unresolved failed or uncertain (`unknown`) publication stages
 * for dashboard badges, filters, and real-time error toasts.
 */
export async function listActiveUploadFailureAlerts(
  db: DbConnection,
): Promise<UploadFailureAlertsPayload> {
  const [stageRows, cartRows] = await Promise.all([
    db
      .select({
        stageId: autoScheduleStages.id,
        stageKind: autoScheduleStages.kind,
        queueId: autoScheduleStages.queueId,
        status: autoScheduleStages.status,
        attemptNumber: autoScheduleStages.attemptNumber,
        providerId: autoScheduleStages.providerId,
        failureCode: autoScheduleStages.failureCode,
        failureMessage: autoScheduleStages.failureMessage,
        submissionSnapshot: autoScheduleStages.submissionSnapshot,
        updatedAt: autoScheduleStages.updatedAt,
        contentId: autoScheduleQueue.contentId,
        platform: autoScheduleQueue.platform,
        contentCode: contents.contentCode,
        accountUsername: accounts.username,
        deviceName: workspaceDevices.name,
      })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
      .innerJoin(accounts, eq(accounts.id, autoScheduleQueue.accountId))
      .leftJoin(workspaceDevices, eq(workspaceDevices.id, autoScheduleStages.providerAccountId))
      .where(inArray(autoScheduleStages.status, ['failed', 'unknown']))
      .orderBy(desc(autoScheduleStages.updatedAt))
      .limit(200),
    db
      .select({
        jobId: tiktokCartJobs.id,
        status: tiktokCartJobs.status,
        attemptNumber: tiktokCartJobs.attemptNumber,
        failureCode: tiktokCartJobs.failureCode,
        failureMessage: tiktokCartJobs.failureMessage,
        failureScreenshotKey: tiktokCartJobs.failureScreenshotKey,
        updatedAt: tiktokCartJobs.updatedAt,
        contentId: tiktokCartJobs.contentId,
        contentCode: contents.contentCode,
        accountUsername: accounts.username,
        deviceName: workspaceDevices.name,
      })
      .from(tiktokCartJobs)
      .innerJoin(contents, eq(contents.id, tiktokCartJobs.contentId))
      .innerJoin(accounts, eq(accounts.id, tiktokCartJobs.accountId))
      .leftJoin(workspaceDevices, eq(workspaceDevices.id, tiktokCartJobs.deviceId))
      .where(inArray(tiktokCartJobs.status, ['failed', 'unknown', 'missed']))
      .orderBy(desc(tiktokCartJobs.updatedAt))
      .limit(100),
  ])

  const contentIdSet = new Set<string>()
  const combined: UploadFailureAlertItem[] = []

  for (const row of stageRows) {
    const status = row.status === 'unknown' ? 'unknown' : 'failed'
    const isCommentStage = row.stageKind === 'comment'
    contentIdSet.add(row.contentId)
    const failureMessage =
      row.failureMessage?.trim() ||
      (status === 'unknown'
        ? isCommentStage
          ? 'Status komentar otomatis belum pasti — periksa kolom komentar di HP'
          : 'Status unggahan belum pasti — periksa langsung di HP sebelum kirim ulang'
        : isCommentStage
          ? 'Gagal mengirim komentar otomatis'
          : 'Gagal mengunggah konten')

    combined.push({
      alertKey: buildFailureAlertKey({
        stageId: row.stageId,
        attemptNumber: row.attemptNumber,
        status,
        updatedAt: row.updatedAt,
      }),
      stageId: row.stageId,
      queueId: row.queueId,
      contentId: row.contentId,
      contentCode: row.contentCode,
      platform: row.platform,
      accountUsername: row.accountUsername.replace(/^@+/, ''),
      status,
      attemptNumber: row.attemptNumber,
      providerId: row.providerId ?? null,
      deviceName: row.deviceName ?? null,
      deviceSlotNumber: row.submissionSnapshot?.deviceSlotNumber ?? null,
      failureCode: row.failureCode ?? null,
      failureMessage,
      failureScreenshotKey: row.submissionSnapshot?.lastFailureScreenshotKey ?? null,
      failedAt: row.updatedAt,
    })
  }

  for (const row of cartRows) {
    const status = row.status === 'unknown' ? 'unknown' : 'failed'
    contentIdSet.add(row.contentId)
    const failureMessage =
      row.failureMessage?.trim() ||
      (status === 'unknown'
        ? 'Status pasang keranjang TikTok belum pasti — periksa video di HP'
        : 'Gagal memasang keranjang kuning TikTok')
    combined.push({
      alertKey: buildFailureAlertKey({
        stageId: `cart:${row.jobId}`,
        attemptNumber: row.attemptNumber,
        status,
        updatedAt: row.updatedAt,
      }),
      stageId: row.jobId,
      queueId: `cart:${row.jobId}`,
      contentId: row.contentId,
      contentCode: row.contentCode,
      platform: 'tiktok',
      accountUsername: row.accountUsername.replace(/^@+/, ''),
      status,
      attemptNumber: row.attemptNumber,
      providerId: 'mobile-mcp',
      deviceName: row.deviceName ?? null,
      deviceSlotNumber: null,
      failureCode: row.failureCode ?? null,
      failureMessage,
      failureScreenshotKey: row.failureScreenshotKey ?? null,
      failedAt: row.updatedAt,
    })
  }

  combined.sort((a, b) => Date.parse(b.failedAt) - Date.parse(a.failedAt))

  return {
    totalCount: combined.length,
    contentIds: [...contentIdSet],
    items: combined.slice(0, 100),
  }
}
