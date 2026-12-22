import 'server-only'
import * as React from 'react'
import { and, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { creators, creatorPortalProfiles, iamIdentities, iamPrincipalMappings } from '@/db/schema'
import { getActiveStaffMember } from '@/lib/api-team'
import { normalizeUsername } from '@/lib/staff-auth'
import { parseSessionToken } from '@/lib/dashboard-auth'
import { readAuthRuntimeConfig } from './runtime-config'
import { createAuthProvider, AuthProviderError } from './supabase-client'
import { createOpaqueSession, hashSessionToken, isOpaqueSessionToken, readOpaqueSession, revokeOpaqueSession } from './session-store'
import { refreshOpaqueSession } from './session-refresh'
import { resolveStaffApplicationAccess } from './identity-store'
import type { AuthRealm } from './provider'

/** Deliberately ignores provider configuration and active/state flags: once an
 * enrollment is reserved, a flag rollback must not resurrect legacy credentials.
 */
export async function hasPrincipalEnrollment(db: DbConnection, realm: AuthRealm, principalId: string) {
  const column = realm === 'staff' ? iamPrincipalMappings.staffId : iamPrincipalMappings.creatorProfileId
  return (await db.select({ id: iamPrincipalMappings.id }).from(iamPrincipalMappings)
    .where(and(eq(column, principalId), eq(iamPrincipalMappings.realm, realm))).limit(1)).length > 0
}

const inFlightProviderSessions = new WeakMap<object, Map<string, Promise<Awaited<ReturnType<typeof readOpaqueSession>>>>>()

export async function resolveProviderSession(db: DbConnection, token: string | undefined, realm: AuthRealm) {
  if (!isOpaqueSessionToken(token)) return null
  const config = readAuthRuntimeConfig(process.env)
  if (config.provider !== 'supabase') return null
  const key = `${realm}:${hashSessionToken(token)}`
  let bucket = inFlightProviderSessions.get(db)
  if (!bucket) {
    bucket = new Map()
    inFlightProviderSessions.set(db, bucket)
  }
  const existing = bucket.get(key)
  if (existing) return existing

  const run = (async () => {
    const provider = createAuthProvider(config)
    const session = await refreshOpaqueSession(db, token, { ...config, realm }, provider.refresh)
    if (!session) return null
    // getUser confirms provider identity, not immediate upstream session revocation.
    // Local revocation/grants are authoritative; remote logout bounds are documented.
    try {
      const user = await provider.user(session.envelope.accessToken)
      if (user.subject !== session.subject) return null
    } catch (error) {
      if (error instanceof AuthProviderError && error.kind === 'invalid_credentials') return null
      throw error
    }
    // Re-read local revocation/grants after the network round trip too.
    return readOpaqueSession(db, token, { ...config, realm })
  })().finally(() => {
    if (bucket?.get(key) === run) bucket.delete(key)
  })
  bucket.set(key, run)
  return run
}

// Memoize per RSC render pass; falls back to direct execution outside RSC runtimes.
const requestCache: <T extends (...args: never[]) => unknown>(fn: T) => T =
  typeof React.cache === 'function' ? React.cache : (fn) => fn

const resolveStaffTokenCached = requestCache(async (db: DbConnection, token: string | undefined) => {
  if (isOpaqueSessionToken(token)) {
    const session = await resolveProviderSession(db, token, 'staff')
    if (!session) return null
    return getActiveStaffMember(db, session.principalId)
  }
  const legacy = parseSessionToken(token)
  if (!legacy || await hasPrincipalEnrollment(db, 'staff', legacy.memberId)) return null
  return getActiveStaffMember(db, legacy.memberId)
})

export async function resolveStaffToken(db: DbConnection, token: string | undefined) {
  return resolveStaffTokenCached(db, token)
}

/** Presence of a mapping is distinct from a successful provider login. */
export function normalizeLoginIdentifier(rawIdentifier: string) {
  const trimmed = rawIdentifier.trim().toLowerCase()
  return trimmed.includes('@') ? trimmed : normalizeUsername(trimmed)
}

export async function findLoginEnrollment(db: DbConnection, realm: AuthRealm, rawIdentifier: string) {
  const identifier = normalizeLoginIdentifier(rawIdentifier)
  const config = readAuthRuntimeConfig(process.env)
  const emailLogin = identifier.includes('@')
  if (emailLogin && config.provider !== 'supabase') return []
  const identityColumn = emailLogin ? iamIdentities.email : iamIdentities.username
  const rows = await db.select({ identity: iamIdentities, mapping: iamPrincipalMappings }).from(iamIdentities)
    .innerJoin(iamPrincipalMappings, eq(iamPrincipalMappings.identityId, iamIdentities.id))
    .where(and(eq(iamIdentities.realm, realm), eq(identityColumn, identifier),
      ...(config.provider === 'supabase' ? [eq(iamIdentities.issuer, config.issuer), eq(iamPrincipalMappings.organizationId, config.organizationId), eq(iamPrincipalMappings.applicationId, config.applicationId)] : [])))
    .limit(2)
  return rows
}

export const findUsernameEnrollment = findLoginEnrollment

export async function loginEnrolledPrincipal(db: DbConnection, realm: AuthRealm, identifier: string, password: string) {
  const config = readAuthRuntimeConfig(process.env)
  if (config.provider !== 'supabase') throw new AuthProviderError('unavailable')
  const identifierNormalized = normalizeLoginIdentifier(identifier)
  const rows = await findLoginEnrollment(db, realm, identifierNormalized)
  const enrollment = rows.find(row => row.identity.issuer === config.issuer && row.mapping.organizationId === config.organizationId && row.mapping.applicationId === config.applicationId)
  if (!enrollment || !enrollment.mapping.active || !enrollment.identity.active || enrollment.identity.state !== 'provisioned' || !enrollment.identity.subject) {
    throw new AuthProviderError('invalid_credentials')
  }
  if (realm === 'staff') {
    const access = await resolveStaffApplicationAccess(db, { ...config, subject: enrollment.identity.subject })
    if (access.status !== 'authorized') throw new AuthProviderError('invalid_credentials')
  } else {
    const [row] = await db.select({ profile: creatorPortalProfiles, creator: creators }).from(creatorPortalProfiles)
      .innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId))
      .where(eq(creatorPortalProfiles.id, enrollment.mapping.creatorProfileId ?? '')).limit(1)
    if (!row || row.profile.archivedAt || row.creator.archivedAt || row.creator.employmentStatus !== 'freelance') throw new AuthProviderError('invalid_credentials')
  }
  const provider = createAuthProvider(config)
  if (rows.length !== 1) throw new AuthProviderError('invalid_credentials')
  const tokens = await provider.password(enrollment.identity.email, password)
  if (tokens.subject !== enrollment.identity.subject || tokens.email !== enrollment.identity.email || !tokens.emailConfirmedAt) {
    await provider.logout(tokens.accessToken).catch(() => {})
    throw new AuthProviderError('invalid_credentials')
  }
  // Password-only login is the selected policy for every role. Authorization
  // still depends on fresh company/app grants and the local principal's role.
  return createOpaqueSession(db, { mappingId: enrollment.mapping.id, identityRevision: enrollment.identity.revision, ...tokens, assuranceLevel: 'aal1' })
}

export async function logoutProviderSession(db: DbConnection, token: string | undefined, realm: AuthRealm) {
  // Read server-only tokens first, but revoke local access before any remote call.
  let session: Awaited<ReturnType<typeof readOpaqueSession>> = null
  let config: ReturnType<typeof readAuthRuntimeConfig> = { provider: 'legacy' }
  try {
    config = readAuthRuntimeConfig(process.env)
    if (config.provider === 'supabase') session = await readOpaqueSession(db, token, { ...config, realm })
  } catch { /* Local logout must still work during provider misconfiguration. */ }
  await revokeOpaqueSession(db, token)
  if (session && config.provider === 'supabase') await createAuthProvider(config).logout(session.envelope.accessToken).catch(() => {})
}
