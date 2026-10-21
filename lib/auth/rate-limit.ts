import 'server-only'
import { createHash } from 'node:crypto'
import { and, eq, lt, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamIdentities, iamLoginLimits, iamPrincipalMappings } from '@/db/schema'
import type { AuthRealm } from './provider'
import { normalizeLoginIdentifier } from './runtime'
import { readAuthRuntimeConfig } from './runtime-config'

/** Username buckets work across processes; never trust arbitrary forwarded IPs.
 * Edge/source rate limits remain an operational requirement against distributed
 * random-username floods and deliberate account lockout attempts.
 */
export async function canonicalLoginRateIdentifier(db: DbConnection, realm: AuthRealm, rawIdentifier: string) {
  const identifier = normalizeLoginIdentifier(rawIdentifier)
  let config: ReturnType<typeof readAuthRuntimeConfig>
  try { config = readAuthRuntimeConfig(process.env) } catch { return identifier }
  if (config.provider !== 'supabase') return identifier
  const identityColumn = identifier.includes('@') ? iamIdentities.email : iamIdentities.username
  const rows = await db.select({ identityId: iamIdentities.id }).from(iamIdentities)
    .innerJoin(iamPrincipalMappings, eq(iamPrincipalMappings.identityId, iamIdentities.id))
    .where(and(eq(identityColumn, identifier), eq(iamIdentities.realm, realm), eq(iamIdentities.issuer, config.issuer),
      eq(iamPrincipalMappings.organizationId, config.organizationId), eq(iamPrincipalMappings.applicationId, config.applicationId)))
    .limit(2)
  return rows.length === 1 ? `identity:${rows[0].identityId}` : identifier
}

export async function reserveLoginAttempt(db: DbConnection, realm: AuthRealm, identifier: string, now = Date.now()) {
  const time = new Date(now).toISOString()
  const expiresAt = new Date(now + 15 * 60_000).toISOString()
  const canonical = await canonicalLoginRateIdentifier(db, realm, identifier)
  const key = createHash('sha256').update(`${realm}:${canonical.trim().toLowerCase()}`).digest('hex')
  await db.delete(iamLoginLimits).where(lt(iamLoginLimits.expiresAt, time))
  const [row] = await db.insert(iamLoginLimits).values({ key, count: 1, expiresAt })
    .onConflictDoUpdate({ target: iamLoginLimits.key, set: { count: sql`${iamLoginLimits.count} + 1` } }).returning()
  return row.count <= 8
}
