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
 * Accept only http(s) URLs — these strings are rendered as hrefs in the
 * dashboard, so a `javascript:` URL from the agent would be stored XSS.
 */
export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? value : null
  } catch {
    return null
  }
}

/** Coerce a metric to a non-negative finite integer, else fall back. */
function metricInt(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number.NaN
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null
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
      likes: metricInt(report.metrics.likes) ?? 0,
      replies: metricInt(report.metrics.replies) ?? 0,
      reposts: metricInt(report.metrics.reposts) ?? 0,
      quotes: metricInt(report.metrics.quotes) ?? 0,
    })
  }

  await logActivity(db, 'hunt_reported', { postUrl: report.postUrl, created })
  await generateTasks(db)
  return { id: hunt.id, created, alreadyUsed: hunt.status === 'used' }
}
