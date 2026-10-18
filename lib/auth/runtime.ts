import 'server-only'
import { and, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { creators, freelancerProfiles, iamIdentities, iamPrincipalMappings, teamMembers } from '@/db/schema'
import { getActiveStaffMember } from '@/lib/api-team'
import { normalizeUsername } from '@/lib/staff-auth'
import { parseSessionToken } from '@/lib/dashboard-auth'
import { readAuthRuntimeConfig } from './runtime-config'
import { createAuthProvider, AuthProviderError } from './supabase-client'
import { createOpaqueSession, isOpaqueSessionToken, readOpaqueSession, revokeOpaqueSession } from './session-store'
import { refreshOpaqueSession } from './session-refresh'
import { resolveStaffApplicationAccess } from './identity-store'
import { beginMfaLogin } from './mfa'
import type { AuthRealm } from './provider'

/** Deliberately ignores provider configuration and active/state flags: once an
 * enrollment is reserved, a flag rollback must not resurrect legacy credentials.
 */
export async function hasPrincipalEnrollment(db: DbConnection, realm: AuthRealm, principalId: string) {
  const column = realm === 'staff' ? iamPrincipalMappings.staffId : iamPrincipalMappings.creatorProfileId
  return (await db.select({ id: iamPrincipalMappings.id }).from(iamPrincipalMappings)
    .where(and(eq(column, principalId), eq(iamPrincipalMappings.realm, realm))).limit(1)).length > 0
}

export async function resolveProviderSession(db: DbConnection, token: string | undefined, realm: AuthRealm) {
  if (!isOpaqueSessionToken(token)) return null
  const config = readAuthRuntimeConfig(process.env)
  if (config.provider !== 'supabase') return null
  const provider = createAuthProvider(config)
  const session = await refreshOpaqueSession(db, token, { ...config, realm }, provider.refresh)
  if (!session) return null
  // getUser confirms provider identity, not immediate upstream session revocation.
  // Local revocation/grants are authoritative; remote logout bounds are documented.
  const user = await provider.user(session.envelope.accessToken)
  if (user.subject !== session.subject) return null
  // Re-read local revocation/grants after the network round trip too.
  return readOpaqueSession(db, token, { ...config, realm })
}

export async function resolveStaffToken(db: DbConnection, token: string | undefined) {
  if (isOpaqueSessionToken(token)) {
    const session = await resolveProviderSession(db, token, 'staff')
    if (!session) return null
    const member = await getActiveStaffMember(db, session.principalId)
    if (member?.role === 'admin' && session.envelope.assuranceLevel !== 'aal2') return null
    return member
  }
  const legacy = parseSessionToken(token)
  if (!legacy || await hasPrincipalEnrollment(db, 'staff', legacy.memberId)) return null
  return getActiveStaffMember(db, legacy.memberId)
}

/** Presence of a mapping is distinct from a successful provider login. */
export async function findUsernameEnrollment(db: DbConnection, realm: AuthRealm, rawUsername: string) {
  const username = normalizeUsername(rawUsername)
  const config = readAuthRuntimeConfig(process.env)
  const rows = await db.select({ identity: iamIdentities, mapping: iamPrincipalMappings }).from(iamIdentities)
    .innerJoin(iamPrincipalMappings, eq(iamPrincipalMappings.identityId, iamIdentities.id))
    .where(and(eq(iamIdentities.realm, realm), eq(iamIdentities.username, username),
      ...(config.provider === 'supabase' ? [eq(iamIdentities.issuer, config.issuer), eq(iamPrincipalMappings.organizationId, config.organizationId), eq(iamPrincipalMappings.applicationId, config.applicationId)] : [])))
    .limit(2)
  return rows
}

export async function loginEnrolledPrincipal(db: DbConnection, realm: AuthRealm, username: string, password: string) {
  const config = readAuthRuntimeConfig(process.env)
  if (config.provider !== 'supabase') throw new AuthProviderError('unavailable')
  const rows = await findUsernameEnrollment(db, realm, username)
  const enrollment = rows.find(row => row.identity.issuer === config.issuer && row.mapping.organizationId === config.organizationId && row.mapping.applicationId === config.applicationId)
  if (!enrollment || !enrollment.mapping.active || !enrollment.identity.active || enrollment.identity.state !== 'provisioned' || !enrollment.identity.subject) {
    throw new AuthProviderError('invalid_credentials')
  }
  if (realm === 'staff') {
    const access = await resolveStaffApplicationAccess(db, { ...config, subject: enrollment.identity.subject })
    if (access.status !== 'authorized') throw new AuthProviderError('invalid_credentials')
  } else {
    const [row] = await db.select({ profile: freelancerProfiles, creator: creators }).from(freelancerProfiles)
      .innerJoin(creators, eq(creators.id, freelancerProfiles.creatorId))
      .where(eq(freelancerProfiles.id, enrollment.mapping.creatorProfileId ?? '')).limit(1)
    if (!row || row.profile.archivedAt || row.creator.archivedAt || row.creator.employmentStatus !== 'freelance') throw new AuthProviderError('invalid_credentials')
  }
  const provider = createAuthProvider(config)
  if (rows.length !== 1) throw new AuthProviderError('invalid_credentials')
  const tokens = await provider.password(enrollment.identity.email, password)
  if (tokens.subject !== enrollment.identity.subject) {
    await provider.logout(tokens.accessToken).catch(() => {})
    throw new AuthProviderError('invalid_credentials')
  }
  // Privileged login gets a five-minute MFA challenge, never an app session.
  if (realm === 'staff') {
    const [staff] = await db.select({ role: teamMembers.role }).from(teamMembers).where(eq(teamMembers.id, enrollment.mapping.staffId ?? '')).limit(1)
    if (staff?.role === 'admin') {
      const challenge = await provider.mfaStart(tokens)
      const pending = await beginMfaLogin(db, { mappingId: enrollment.mapping.id, identityRevision: enrollment.identity.revision,
        tokens, factorId: challenge.factorId, challengeId: challenge.challengeId })
      return { status: 'mfa_required' as const, ...pending, enrollment: challenge.enrollment }
    }
  }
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
