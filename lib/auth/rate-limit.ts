import 'server-only'
import { createHash } from 'node:crypto'
import { lt, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamLoginLimits } from '@/db/schema'
import type { AuthRealm } from './provider'

/** Username buckets work across processes; never trust arbitrary forwarded IPs.
 * Edge/source rate limits remain an operational requirement against distributed
 * random-username floods and deliberate account lockout attempts.
 */
export async function reserveLoginAttempt(db: DbConnection, realm: AuthRealm, username: string, now = Date.now()) {
  const time = new Date(now).toISOString()
  const expiresAt = new Date(now + 15 * 60_000).toISOString()
  const key = createHash('sha256').update(`${realm}:${username.trim().toLowerCase()}`).digest('hex')
  await db.delete(iamLoginLimits).where(lt(iamLoginLimits.expiresAt, time))
  const [row] = await db.insert(iamLoginLimits).values({ key, count: 1, expiresAt })
    .onConflictDoUpdate({ target: iamLoginLimits.key, set: { count: sql`${iamLoginLimits.count} + 1` } }).returning()
  return row.count <= 8
}
