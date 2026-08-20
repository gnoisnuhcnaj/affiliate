import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { huntMetrics, hunts } from '@/db/schema'
import { logActivity } from './activity-log'
import { generateTasks } from './task-generation'

export interface HuntReport {
  postUrl: string
  authorUsername: string
  postText?: string
  postedAt?: string
  metrics?: { likes?: number; replies?: number; reposts?: number; quotes?: number }
}

export interface HuntReportResult {
  id: string
  created: boolean
  alreadyUsed: boolean
}

/**
 * Upsert a hunted post by postUrl and append a metrics snapshot.
 * New hunts immediately become pending tasks (round-robin over active collections).
 */
export async function reportHunt(db: DbConnection, report: HuntReport): Promise<HuntReportResult> {
  const existing = (await db.select().from(hunts).where(eq(hunts.postUrl, report.postUrl)))[0]

  let hunt = existing
  let created = false
  if (!hunt) {
    const id = nanoid()
    await db.insert(hunts).values({
      id,
      postUrl: report.postUrl,
      authorUsername: report.authorUsername,
      postText: report.postText ?? null,
      postedAt: report.postedAt ?? null,
    })
    hunt = (await db.select().from(hunts).where(eq(hunts.id, id)))[0]
    created = true
  }
  if (!hunt) throw new Error('hunt insert failed')

  if (report.metrics) {
    await db.insert(huntMetrics).values({
      id: nanoid(),
      huntId: hunt.id,
      likes: report.metrics.likes ?? 0,
      replies: report.metrics.replies ?? 0,
      reposts: report.metrics.reposts ?? 0,
      quotes: report.metrics.quotes ?? 0,
    })
  }

  await logActivity(db, 'hunt_reported', { postUrl: report.postUrl, created })
  await generateTasks(db)
  return { id: hunt.id, created, alreadyUsed: hunt.status === 'used' }
}
