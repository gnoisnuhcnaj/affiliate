import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { collections, hunts, tasks } from '@/db/schema'

/**
 * Create a post_comment task for every hunt that is still 'new'
 * and does not have a task yet. Collections are picked round-robin
 * (ordered by createdAt) so traffic is spread across products.
 * Returns the number of tasks created. Idempotent.
 */
export async function generateTasks(db: DbConnection): Promise<number> {
  const activeCollections = await db
    .select()
    .from(collections)
    .where(eq(collections.status, 'active'))
    .orderBy(asc(collections.createdAt))
  if (activeCollections.length === 0) return 0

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
    const collection = activeCollections[cursor % activeCollections.length]
    cursor += 1
    await db.insert(tasks).values({
      id: nanoid(),
      collectionId: collection.id,
      huntId: hunt.id,
    })
    created += 1
  }
  return created
}
