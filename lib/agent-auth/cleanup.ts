import 'server-only'
import { and, eq, lt, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { agentConsentRequests, agentAuthorizationCodes } from '@/db/schema'
/** Trusted scoped maintenance only. Refresh replay records are deliberately NOT pruned before family retirement. */
export async function pruneAgentEphemeralSecrets(db: DbConnection, workspaceId: string, now = Date.now()) {
  const time = new Date(now).toISOString()
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-prune:${workspaceId}`}))`)
  const consents = await db.delete(agentConsentRequests).where(and(eq(agentConsentRequests.workspaceId, workspaceId), lt(agentConsentRequests.expiresAt, time))).returning()
  const codes = await db.delete(agentAuthorizationCodes).where(and(eq(agentAuthorizationCodes.workspaceId, workspaceId), lt(agentAuthorizationCodes.expiresAt, time))).returning()
  return { expiredConsents: consents.length, expiredCodes: codes.length }
}
