import { desc, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { activityLog } from '@/db/schema'

export const AGENT_ONLINE_WINDOW_MS = 60 * 60 * 1000 // 1 hour

export async function lastHeartbeatAt(db: DbConnection): Promise<string | null> {
  const rows = await db
    .select({ createdAt: activityLog.createdAt })
    .from(activityLog)
    .where(eq(activityLog.event, 'heartbeat'))
    .orderBy(desc(activityLog.createdAt))
  const row = rows[0]
  return row?.createdAt ?? null
}

export function isAgentOnline(lastHeartbeat: string | null, now: Date = new Date()): boolean {
  if (!lastHeartbeat) return false
  return now.getTime() - new Date(lastHeartbeat).getTime() < AGENT_ONLINE_WINDOW_MS
}
