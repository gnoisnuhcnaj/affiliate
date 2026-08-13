import { nanoid } from 'nanoid'
import type { Db } from '@/db'
import { activityLog } from '@/db/schema'

/** Append an event to the activity log (agent communication trace). */
export async function logActivity(db: Db, event: string, detail?: unknown): Promise<void> {
  await db.insert(activityLog).values({
    id: nanoid(),
    event,
    detail: detail === undefined ? null : JSON.stringify(detail),
  })
}
