import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { METRIC_KEYS, hunts, postings, tasks } from '@/db/schema'
import type { TargetSnapshot } from '@/db/schema'
import type { TrackerAccountStatus } from '@/lib/tracker'
import { logActivity } from './activity-log'

export interface PostingReport {
  taskId: string
  commentPermalink: string
  captionUsed: string
  postedAt: string
  /** Untrusted agent payload; validated by normalizeSnapshot before storing. */
  targetSnapshot?: unknown
}

/** Accept only known account statuses; anything else defaults to active. */
export function normalizeAccountStatus(value: string): TrackerAccountStatus {
  return value === 'paused' ? 'paused' : 'active'
}

/** Keep every metric that is a finite non-negative number; drop the rest field-by-field. */
function normalizeMetrics(value: unknown): TargetSnapshot['metrics'] | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const raw = value as Record<string, unknown>
  const metrics: NonNullable<TargetSnapshot['metrics']> = {}
  for (const key of METRIC_KEYS) {
    const v = raw[key]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) metrics[key] = v
  }
  return Object.keys(metrics).length > 0 ? metrics : undefined
}

/** Keep only the known snapshot shape; drop anything unexpected or malformed. */
function normalizeSnapshot(raw: unknown): TargetSnapshot | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  const snapshot: TargetSnapshot = {}
  if (typeof r.authorUsername === 'string' && r.authorUsername.trim()) snapshot.authorUsername = r.authorUsername.trim()
  // Agent-controlled text: cap it before storing.
  if (typeof r.postText === 'string') snapshot.postText = r.postText.slice(0, 5000)
  const metrics = normalizeMetrics(r.metrics)
  if (metrics) snapshot.metrics = metrics
  return Object.keys(snapshot).length > 0 ? snapshot : null
}

/**
 * Record a successful comment posted by the agent.
 * Valid only when the task is currently 'assigned' (prevents duplicate reports).
 * Effects: insert postings row, task -> done, hunt -> used.
 * Uses transaction to ensure all operations succeed or fail together.
 */
export async function reportPosting(db: DbConnection, report: PostingReport): Promise<boolean> {
  const selectedTasks = await db.select().from(tasks).where(eq(tasks.id, report.taskId))
  const task = selectedTasks.at(0)
  if (!task || task.status !== 'assigned' || !task.accountId) return false

  const selectedHunts = await db.select().from(hunts).where(eq(hunts.id, task.huntId))
  const hunt = selectedHunts.at(0)
  if (!hunt) return false

  try {
    const snapshot = normalizeSnapshot(report.targetSnapshot)
    await db.transaction(async (tx) => {
      const values = {
        id: nanoid(),
        taskId: task.id,
        collectionId: task.collectionId,
        accountId: task.accountId as string,
        targetPostUrl: hunt.postUrl,
        commentPermalink: report.commentPermalink,
        captionUsed: report.captionUsed,
        postedAt: report.postedAt,
        targetSnapshot: snapshot === null ? undefined : snapshot,
      } satisfies typeof postings.$inferInsert
      await tx.insert(postings).values(values)
      await tx
        .update(tasks)
        .set({ status: 'done', completedAt: new Date().toISOString() })
        .where(eq(tasks.id, task.id))
      await tx.update(hunts).set({ status: 'used' }).where(eq(hunts.id, hunt.id))
      await logActivity(tx as unknown as DbConnection, 'post_reported', { taskId: task.id })
    })
    return true
  } catch {
    return false
  }
}
