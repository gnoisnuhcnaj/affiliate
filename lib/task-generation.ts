import { and, asc, eq, exists, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { contentProducts, contents, hunts, tasks } from '@/db/schema'

/**
 * Assets the agent can spread (ADR-0012). Reel is excluded: the agent can't
 * post a video comment yet, so a reel task would never get a payload.
 */
export const POSTABLE_JENIS: string[] = ['single_photo', 'carousel']

/**
 * Create a post_comment task for every hunt that is still 'new'
 * and does not have a task yet. Eligible Content items are picked round-robin
 * (oldest first, id as tie-break) so traffic is spread across assets.
 * Returns the number of tasks created. Idempotent.
 */
export async function generateTasks(db: DbConnection): Promise<number> {
  const eligible = await db
    .select({ id: contents.id })
    .from(contents)
    .where(
      and(
        sql`${contents.jenis} IN ('single_photo', 'carousel')`,
        // A Content with no product has no link to post — never task it.
        exists(db.select().from(contentProducts).where(eq(contentProducts.contentId, contents.id))),
      ),
    )
    .orderBy(asc(contents.uploadedAt), asc(contents.id))
  if (eligible.length === 0) return 0

  const untargeted = await db
    .select({ hunt: hunts })
    .from(hunts)
    .leftJoin(tasks, eq(hunts.id, tasks.huntId))
    .where(and(eq(hunts.status, 'new'), isNull(tasks.id)))
    .orderBy(asc(hunts.huntedAt))
  if (untargeted.length === 0) return 0

  const totalRows = await db
    .select({ count: sql<number>`count(*)` })
    .from(tasks)
  const totalRow = totalRows[0]
  let cursor = Number(totalRow?.count ?? 0)

  let created = 0
  for (const { hunt } of untargeted) {
    const content = eligible[cursor % eligible.length]
    cursor += 1
    await db.insert(tasks).values({
      id: nanoid(),
      contentId: content.id,
      huntId: hunt.id,
    })
    created += 1
  }
  return created
}
