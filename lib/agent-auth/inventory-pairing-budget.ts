import 'server-only'
import { eq, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { workspaceBridges } from '@/db/schema'
import { reserveAgentAttempt } from './rate-limit'

/** Caller must hold a scoped transaction. One fixed workspace bucket, never caller-minted keys.
 * Retain history rather than delete credentials/devices referenced by grants/jobs. At the hard
 * cap, operator-reviewed archival is required; expiry/revoke never silently frees storage budget.
 */
export async function reserveInventoryPairing(db: DbConnection, workspaceId: string) {
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${`inventory-pairing:${workspaceId}`}))`)
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(workspaceBridges).where(eq(workspaceBridges.workspaceId, workspaceId))
  if (!row || !Number.isSafeInteger(row.count) || row.count >= 100) return false
  return reserveAgentAttempt(db, workspaceId, 'internal-inventory-pairing', 'consent')
}
