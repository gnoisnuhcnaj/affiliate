import 'server-only'
import { and, desc, eq, ne } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { mobileDeviceExecutionLogs as logs } from '@/db/schema'
import type { LastPhoneJob } from './phone-job-status'

/** The newest finished job per phone, platform and kind; a missed schedule says nothing about the app. */
export async function listLastPhoneJobs(db: DbConnection, workspaceId: string): Promise<LastPhoneJob[]> {
  const rows = await db
    .selectDistinctOn([logs.deviceId, logs.platform, logs.jobKind], {
      deviceId: logs.deviceId,
      platform: logs.platform,
      jobKind: logs.jobKind,
      outcome: logs.outcome,
      failureCode: logs.failureCode,
      message: logs.failureMessage,
      at: logs.finishedAt,
    })
    .from(logs)
    .where(and(eq(logs.workspaceId, workspaceId), ne(logs.outcome, 'missed')))
    .orderBy(logs.deviceId, logs.platform, logs.jobKind, desc(logs.finishedAt))
  return rows as LastPhoneJob[]
}
