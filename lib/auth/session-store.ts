import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { creators, creatorPortalProfiles, iamApplications, iamIdentities, iamOrganizations, iamPrincipalMappings, iamSessions } from '@/db/schema'
import { decryptSecret, encryptSecret } from '@/lib/crypto'
import type { AuthRealm } from './provider'
import { resolveStaffApplicationAccess } from './identity-store'

import { PERSISTENT_SESSION_TTL_MS } from './session-policy'

export const OPAQUE_SESSION_TTL_MS = PERSISTENT_SESSION_TTL_MS
const COOKIE_PATTERN = /^sb1_[A-Za-z0-9_-]{43}$/
const envelopeSchema = z.object({
  version: z.literal(1), tokenHash: z.string(), mappingId: z.string(), identityId: z.string(), issuer: z.string(),
  realm: z.enum(['staff', 'creator']), organizationId: z.string(), applicationId: z.string(),
  accessToken: z.string().min(1), refreshToken: z.string().min(1), accessExpiresAt: z.iso.datetime(),
  assuranceLevel: z.enum(['aal1', 'aal2']).default('aal1'),
})
export type SessionTokens = Pick<z.infer<typeof envelopeSchema>, 'accessToken' | 'refreshToken' | 'accessExpiresAt'>
export type SessionScope = { issuer: string; realm: AuthRealm; organizationId: string; applicationId: string }

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function isOpaqueSessionToken(token: string | undefined): token is string {
  return Boolean(token && COOKIE_PATTERN.test(token))
}

async function mappingContext(db: DbConnection, mappingId: string) {
  return (await db.select({ mapping: iamPrincipalMappings, identity: iamIdentities, organization: iamOrganizations, application: iamApplications })
    .from(iamPrincipalMappings)
    .innerJoin(iamIdentities, eq(iamIdentities.id, iamPrincipalMappings.identityId))
    .innerJoin(iamOrganizations, eq(iamOrganizations.id, iamPrincipalMappings.organizationId))
    .innerJoin(iamApplications, eq(iamApplications.id, iamPrincipalMappings.applicationId))
    .where(eq(iamPrincipalMappings.id, mappingId)).limit(1))[0]
}

/** Requires a verified provider response and explicit mapping; never accepts client tokens. */
export async function createOpaqueSession(db: DbConnection, input: SessionTokens & { mappingId: string; identityRevision: number; assuranceLevel?: 'aal1' | 'aal2' }) {
  const context = await mappingContext(db, input.mappingId)
  if (!context || !context.mapping.active || !context.identity.active || context.identity.state !== 'provisioned' ||
    context.identity.revision !== input.identityRevision || !context.organization.active || !context.application.active) {
    throw new Error('Identitas tidak tersedia')
  }
  if (!context.identity.subject) throw new Error('Identitas tidak tersedia')
  if (context.mapping.realm === 'staff') {
    const access = await resolveStaffApplicationAccess(db, { issuer: context.identity.issuer, subject: context.identity.subject,
      organizationId: context.mapping.organizationId, applicationId: context.mapping.applicationId })
    if (access.status !== 'authorized') throw new Error('Akses aplikasi ditolak')
  } else {
    const [row] = await db.select({ profile: creatorPortalProfiles, creator: creators }).from(creatorPortalProfiles)
      .innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId))
      .where(eq(creatorPortalProfiles.id, context.mapping.creatorProfileId ?? '')).limit(1)
    if (!row || row.profile.archivedAt || row.creator.archivedAt || row.creator.employmentStatus !== 'freelance') throw new Error('Akses portal ditolak')
  }
  const token = `sb1_${randomBytes(32).toString('base64url')}`
  const tokenHash = hashSessionToken(token)
  const envelope = envelopeSchema.parse({
    version: 1, tokenHash, mappingId: input.mappingId, identityId: context.identity.id, issuer: context.identity.issuer,
    realm: context.mapping.realm, organizationId: context.mapping.organizationId, applicationId: context.mapping.applicationId,
    accessToken: input.accessToken, refreshToken: input.refreshToken, accessExpiresAt: input.accessExpiresAt, assuranceLevel: input.assuranceLevel ?? 'aal1',
  })
  const expiresAt = new Date(Date.now() + OPAQUE_SESSION_TTL_MS).toISOString()
  await db.insert(iamSessions).values({ tokenHash, mappingId: input.mappingId, identityRevision: input.identityRevision,
    tokensEncrypted: encryptSecret(JSON.stringify(envelope)), expiresAt, accessExpiresAt: input.accessExpiresAt })
  return { token, expiresAt }
}

/** Returns server-only credentials. Never serialize this result into a response. */
export async function readOpaqueSession(db: DbConnection, token: string | undefined, scope: SessionScope) {
  if (!isOpaqueSessionToken(token)) return null
  const tokenHash = hashSessionToken(token)
  const row = (await db.select().from(iamSessions).where(eq(iamSessions.tokenHash, tokenHash)).limit(1))[0]
  if (!row || row.revokedAt || !Number.isFinite(Date.parse(row.expiresAt)) || Date.parse(row.expiresAt) <= Date.now()) return null
  const context = await mappingContext(db, row.mappingId)
  if (!context || !context.mapping.active || !context.identity.active || context.identity.state !== 'provisioned' ||
    context.identity.revision !== row.identityRevision || context.identity.issuer !== scope.issuer ||
    context.mapping.realm !== scope.realm || context.mapping.organizationId !== scope.organizationId ||
    context.mapping.applicationId !== scope.applicationId || !context.organization.active || !context.application.active || !context.identity.subject) return null
  let envelope: z.infer<typeof envelopeSchema>
  try { envelope = envelopeSchema.parse(JSON.parse(decryptSecret(row.tokensEncrypted))) } catch { return null }
  if (envelope.tokenHash !== tokenHash || envelope.mappingId !== row.mappingId || envelope.identityId !== context.identity.id ||
    envelope.issuer !== scope.issuer || envelope.realm !== scope.realm || envelope.organizationId !== scope.organizationId ||
    envelope.applicationId !== scope.applicationId || envelope.accessExpiresAt !== row.accessExpiresAt) return null

  let principalId: string
  if (scope.realm === 'staff') {
    const access = await resolveStaffApplicationAccess(db, { ...scope, subject: context.identity.subject })
    if (access.status !== 'authorized') return null
    principalId = access.context.principalId
  } else {
    if (!context.mapping.creatorProfileId) return null
    const profile = (await db.select({ profile: creatorPortalProfiles, creator: creators }).from(creatorPortalProfiles)
      .innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId))
      .where(and(eq(creatorPortalProfiles.id, context.mapping.creatorProfileId))).limit(1))[0]
    if (!profile || profile.profile.archivedAt || profile.creator.archivedAt || profile.creator.employmentStatus !== 'freelance') return null
    principalId = profile.profile.id
  }
  return { row, envelope, principalId, subject: context.identity.subject, identityId: context.identity.id, mapping: context.mapping }
}

export async function revokeOpaqueSession(db: DbConnection, token: string | undefined) {
  if (!isOpaqueSessionToken(token)) return
  await db.update(iamSessions).set({ revokedAt: new Date().toISOString(), refreshLease: null, refreshLeaseExpiresAt: null })
    .where(eq(iamSessions.tokenHash, hashSessionToken(token)))
}
