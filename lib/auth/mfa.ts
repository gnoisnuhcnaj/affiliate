import 'server-only'
import { randomBytes } from 'node:crypto'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { iamIdentities, iamLoginChallenges, iamPrincipalMappings } from '@/db/schema'
import { encryptSecret, decryptSecret } from '@/lib/crypto'
import { createOpaqueSession, hashSessionToken, type SessionScope, type SessionTokens } from './session-store'
import { resolveStaffApplicationAccess } from './identity-store'

const challengeEnvelope = z.object({
  tokenHash: z.string(), mappingId: z.string(), identityRevision: z.number().int(),
  accessToken: z.string(), refreshToken: z.string(), accessExpiresAt: z.iso.datetime(),
})
type VerifyMfa = (tokens: SessionTokens, factorId: string, challengeId: string, code: string) => Promise<SessionTokens & { subject: string; assuranceLevel: 'aal2' }>

export async function beginMfaLogin(db: DbConnection, input: { mappingId: string; identityRevision: number; tokens: SessionTokens; factorId: string; challengeId: string }) {
  const challengeToken = `mfa1_${randomBytes(32).toString('base64url')}`
  const tokenHash = hashSessionToken(challengeToken)
  const envelope = challengeEnvelope.parse({ tokenHash, mappingId: input.mappingId, identityRevision: input.identityRevision, ...input.tokens })
  await db.insert(iamLoginChallenges).values({ tokenHash, mappingId: input.mappingId, identityRevision: input.identityRevision,
    tokensEncrypted: encryptSecret(JSON.stringify(envelope)), factorId: input.factorId, challengeId: input.challengeId,
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() })
  return { challengeToken }
}

export async function finishMfaLogin(db: DbConnection, challengeToken: string, code: string, scope: SessionScope, verify: VerifyMfa) {
  if (!/^mfa1_[A-Za-z0-9_-]{43}$/.test(challengeToken) || !/^\d{6}$/.test(code) || scope.realm !== 'staff') return null
  const tokenHash = hashSessionToken(challengeToken)
  const [row] = await db.select({ challenge: iamLoginChallenges, mapping: iamPrincipalMappings, identity: iamIdentities })
    .from(iamLoginChallenges).innerJoin(iamPrincipalMappings, eq(iamPrincipalMappings.id, iamLoginChallenges.mappingId))
    .innerJoin(iamIdentities, eq(iamIdentities.id, iamPrincipalMappings.identityId))
    .where(and(eq(iamLoginChallenges.tokenHash, tokenHash), isNull(iamLoginChallenges.consumedAt), gt(iamLoginChallenges.expiresAt, new Date().toISOString()))).limit(1)
  if (!row || row.mapping.realm !== scope.realm || row.mapping.organizationId !== scope.organizationId ||
    row.mapping.applicationId !== scope.applicationId || row.identity.issuer !== scope.issuer || !row.identity.subject ||
    row.identity.revision !== row.challenge.identityRevision) return null
  const access = await resolveStaffApplicationAccess(db, { ...scope, subject: row.identity.subject })
  if (access.status !== 'authorized') return null
  // Single attempt per challenge, claimed before provider exchange. Wrong code
  // requires a new password login; prevents replay/concurrent verification.
  const [claimed] = await db.update(iamLoginChallenges).set({ consumedAt: new Date().toISOString(), attempts: 1 })
    .where(and(eq(iamLoginChallenges.tokenHash, tokenHash), isNull(iamLoginChallenges.consumedAt), gt(iamLoginChallenges.expiresAt, new Date().toISOString()))).returning()
  if (!claimed) return null
  try {
    const envelope = challengeEnvelope.parse(JSON.parse(decryptSecret(row.challenge.tokensEncrypted)))
    if (envelope.tokenHash !== tokenHash || envelope.mappingId !== row.mapping.id || envelope.identityRevision !== row.identity.revision) return null
    const tokens = await verify({ accessToken: envelope.accessToken, refreshToken: envelope.refreshToken, accessExpiresAt: envelope.accessExpiresAt }, row.challenge.factorId, row.challenge.challengeId, code)
    if (tokens.subject !== row.identity.subject || tokens.assuranceLevel !== 'aal2' || Date.parse(row.challenge.expiresAt) <= Date.now()) return null
    return await createOpaqueSession(db, { mappingId: row.mapping.id, identityRevision: row.identity.revision, ...tokens, assuranceLevel: 'aal2' })
  } catch { return null }
}
