import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamSessions } from '@/db/schema'
import { encryptSecret } from '@/lib/crypto'
import { readOpaqueSession, revokeOpaqueSession, type SessionScope, type SessionTokens } from './session-store'

export type RefreshProvider = (refreshToken: string) => Promise<SessionTokens & { subject: string; assuranceLevel?: 'aal1' | 'aal2' }>

/** CAS lease spans the network request without holding a DB transaction open.
 * An abandoned lease is ambiguous: force login instead of retrying a used token.
 * Concurrent callers fail closed temporarily; they must not revoke the owner.
 */
export async function refreshOpaqueSession(db: DbConnection, token: string | undefined, scope: SessionScope, refresh: RefreshProvider, wait: () => Promise<void> = () => new Promise(resolve => setTimeout(resolve, 100))) {
  const session = await readOpaqueSession(db, token, scope)
  if (!session) return null
  if (Date.parse(session.row.accessExpiresAt) > Date.now() + 30_000) return session
  const waitForOwner = async () => {
    // Must exceed provider TIMEOUT_MS (10s) so concurrent requests do not fail
    // closed with 401 while a slow but valid token refresh exchange succeeds.
    for (let attempt = 0; attempt < 150; attempt++) {
      const current = await readOpaqueSession(db, token, scope)
      if (!current) return null
      if (!current.row.refreshLease && Date.parse(current.row.accessExpiresAt) > Date.now() + 30_000) return current
      if (current.row.refreshLease && (!current.row.refreshLeaseExpiresAt || Date.parse(current.row.refreshLeaseExpiresAt) <= Date.now())) {
        await revokeOpaqueSession(db, token)
        return null
      }
      await wait()
    }
    return null
  }
  if (session.row.refreshLease) return waitForOwner()
  const lease = randomUUID()
  const [claimed] = await db.update(iamSessions).set({ refreshLease: lease, refreshLeaseExpiresAt: new Date(Date.now() + 30_000).toISOString() })
    .where(and(eq(iamSessions.tokenHash, session.row.tokenHash), eq(iamSessions.version, session.row.version), isNull(iamSessions.revokedAt), isNull(iamSessions.refreshLease)))
    .returning()
  if (!claimed) return waitForOwner()
  try {
    const tokens = await refresh(session.envelope.refreshToken)
    if (tokens.subject !== session.subject || !tokens.accessToken || !tokens.refreshToken ||
      !Number.isFinite(Date.parse(tokens.accessExpiresAt)) || Date.parse(tokens.accessExpiresAt) <= Date.now()) throw new Error('Refresh ditolak')
    if (session.envelope.assuranceLevel === 'aal2' && tokens.assuranceLevel !== 'aal2') throw new Error('MFA assurance ditolak')
    const envelope = { ...session.envelope, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, accessExpiresAt: tokens.accessExpiresAt,
      assuranceLevel: tokens.assuranceLevel ?? 'aal1' }
    const [updated] = await db.update(iamSessions).set({ tokensEncrypted: encryptSecret(JSON.stringify(envelope)),
      accessExpiresAt: tokens.accessExpiresAt, refreshLease: null, refreshLeaseExpiresAt: null, version: session.row.version + 1 })
      .where(and(eq(iamSessions.tokenHash, session.row.tokenHash), eq(iamSessions.version, session.row.version),
        eq(iamSessions.refreshLease, lease), isNull(iamSessions.revokedAt)))
      .returning()
    if (!updated) return null
    return readOpaqueSession(db, token, scope)
  } catch {
    await revokeOpaqueSession(db, token)
    return null
  }
}
