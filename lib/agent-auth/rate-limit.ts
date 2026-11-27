import 'server-only'
import { createHash } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { workspaceSettings } from '@/db/schema'
/** Trusted scoped transaction required. Only registered clients create buckets, not arbitrary request identities. */
export async function reserveAgentAttempt(db: DbConnection, workspaceId: string, clientId: string, action: 'token' | 'consent', now = Date.now()) {
  const key = `agent-rate:${createHash('sha256').update(`${clientId}:${action}`).digest('hex')}`
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${`${workspaceId}:${key}`}))`)
  const [row] = await db.select().from(workspaceSettings).where(and(eq(workspaceSettings.workspaceId, workspaceId), eq(workspaceSettings.key, key)))
  let count = 0, expiresAt = now + 60_000
  if (row) {
    const prior = JSON.parse(row.value) as { count: number; expiresAt: number }
    if (!Number.isSafeInteger(prior.count) || !Number.isSafeInteger(prior.expiresAt)) throw new Error('Invalid rate state')
    if (prior.expiresAt > now) { count = prior.count; expiresAt = prior.expiresAt }
  }
  const limit = action === 'token' ? 30 : 10
  if (count >= limit) return false
  const value = JSON.stringify({ count: count + 1, expiresAt })
  await db.insert(workspaceSettings).values({ workspaceId, key, value }).onConflictDoUpdate({ target: [workspaceSettings.workspaceId, workspaceSettings.key], set: { value } })
  return true
}
