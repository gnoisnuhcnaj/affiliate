import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { Db } from '@/db'
import { hunts, postings, tasks } from '@/db/schema'
import { logActivity } from './activity-log'

export interface PostingReport {
  taskId: string
  commentPermalink: string
  captionUsed: string
  postedAt: string
}

/**
 * Record a successful comment posted by the agent.
 * Valid only when the task is currently 'assigned' (prevents duplicate reports).
 * Effects: insert postings row, task -> done, hunt -> used.
 */
export async function reportPosting(db: Db, report: PostingReport): Promise<boolean> {
  const task = await db.select().from(tasks).where(eq(tasks.id, report.taskId)).get()
  if (!task || task.status !== 'assigned' || !task.accountId) return false

  const hunt = await db.select().from(hunts).where(eq(hunts.id, task.huntId)).get()
  if (!hunt) return false

  await db.insert(postings).values({
    id: nanoid(),
    taskId: task.id,
    collectionId: task.collectionId,
    accountId: task.accountId,
    targetPostUrl: hunt.postUrl,
    commentPermalink: report.commentPermalink,
    captionUsed: report.captionUsed,
    postedAt: report.postedAt,
  })
  await db
    .update(tasks)
    .set({ status: 'done', completedAt: new Date().toISOString() })
    .where(eq(tasks.id, task.id))
  await db.update(hunts).set({ status: 'used' }).where(eq(hunts.id, hunt.id))
  await logActivity(db, 'post_reported', { taskId: task.id })
  return true
}
