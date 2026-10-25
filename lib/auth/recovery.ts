import 'server-only'
import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } from '@/lib/auth/password-policy'
import { randomUUID } from 'node:crypto'
import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { creators, creatorPortalProfiles, iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, iamRecoveryAttempts, teamMembers } from '@/db/schema'
import { encryptSecret, decryptSecret } from '@/lib/crypto'
import { normalizeUsername } from '@/lib/staff-auth'
import { requireCompanyOwner } from './admin-access'
import { hashCapability, isCapability, newCapability, RECOVERY_COOKIE, RECOVERY_TTL_MS, reserveAuthOperation } from './invitation-store'
import type { AuthRealm } from './provider'
import type { SupabaseRuntimeConfig } from './runtime-config'
import { isSelfServiceEnabled } from './self-service'

const passwordSchema = z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH)
const codePattern = /^[0-9]{6,8}$/
type VerifiedRecoveryTokens = { subject: string; accessToken: string; refreshToken: string; accessExpiresAt: string }
export type RecoveryProvider = {
  sendRecovery: (email: string) => Promise<void>
  verifyEmailCode: (email: string, code: string, type: 'recovery') => Promise<VerifiedRecoveryTokens>
  inspectProvisionedUser: (subject: string) => Promise<{ subject: string; email?: string; emailConfirmedAt?: string | null }>
  changeOwnPassword: (accessToken: string, password: string) => Promise<{ subject: string }>
  logout: (accessToken: string) => Promise<void>
}

type RecoveryEnvelope = {
  version: 1; attemptId: string; tokenHash: string; issuer: string; realm: AuthRealm
  identityId: string; subject: string; revision: number; accessToken: string
  refreshToken: string; accessExpiresAt: string
  mappingId: string; principalId: string; originalState: 'provisioned' | 'pending'
}

export function makeRecoveryCapability() { return newCapability('rc1') }

async function hasEmailOwnershipProof(db: DbConnection, identityId: string): Promise<boolean> {
  return Boolean((await db.select({ id: iamProvisionOperations.id }).from(iamProvisionOperations)
    .where(and(eq(iamProvisionOperations.identityId, identityId), eq(iamProvisionOperations.emailOwnershipConfirmed, true))).limit(1))[0])
}

async function enrolledIdentity(db: DbConnection, config: SupabaseRuntimeConfig, realm: AuthRealm, identifier: string) {
  const normalized = identifier.trim().toLowerCase().slice(0, 320)
  const byEmail = normalized.includes('@')
  const lookup = byEmail ? eq(iamIdentities.email, normalized) : eq(iamIdentities.username, normalizeUsername(identifier))
  const rows = await db.select({ identity: iamIdentities, mapping: iamPrincipalMappings })
    .from(iamIdentities).innerJoin(iamPrincipalMappings, and(eq(iamPrincipalMappings.identityId, iamIdentities.id),
      eq(iamPrincipalMappings.realm, realm), eq(iamPrincipalMappings.organizationId, config.organizationId), eq(iamPrincipalMappings.applicationId, config.applicationId)))
    .where(and(eq(iamIdentities.issuer, config.issuer), eq(iamIdentities.realm, realm), lookup)).limit(2)
  if (rows.length !== 1) return null
  const row = rows[0]
  if (!row.identity.subject || !row.identity.active || !row.mapping.active || !await hasEmailOwnershipProof(db, row.identity.id)) return null
  if (row.identity.state === 'pending') {
    const priorRecovery = (await db.select({ id: iamRecoveryAttempts.attemptId }).from(iamRecoveryAttempts).where(and(
      eq(iamRecoveryAttempts.identityId, row.identity.id), eq(iamRecoveryAttempts.issuer, config.issuer),
      eq(iamRecoveryAttempts.realm, realm), eq(iamRecoveryAttempts.subject, row.identity.subject),
      eq(iamRecoveryAttempts.recoverableState, 'provisioned'), eq(iamRecoveryAttempts.state, 'failed'),
    )).orderBy(desc(iamRecoveryAttempts.createdAt)).limit(1))[0]
    if (!priorRecovery) return null
  } else if (row.identity.state !== 'provisioned') return null
  if (realm === 'staff') {
    const [access] = await db.select({ membership: iamMemberships, grant: iamGrants, organization: iamOrganizations, application: iamApplications,
      staff: teamMembers }).from(iamMemberships)
      .innerJoin(iamGrants, and(eq(iamGrants.identityId, iamMemberships.identityId), eq(iamGrants.organizationId, iamMemberships.organizationId), eq(iamGrants.applicationId, config.applicationId)))
      .innerJoin(iamOrganizations, eq(iamOrganizations.id, iamMemberships.organizationId))
      .innerJoin(iamApplications, eq(iamApplications.id, iamGrants.applicationId))
      .innerJoin(teamMembers, eq(teamMembers.id, row.mapping.staffId ?? ''))
      .where(and(eq(iamMemberships.identityId, row.identity.id), eq(iamMemberships.organizationId, config.organizationId))).limit(1)
    if (!access || !access.membership.active || !access.grant.active || !access.organization.active || !access.application.active || access.staff.status !== 'active') return null
  } else {
    const [profile] = await db.select({ profile: creatorPortalProfiles, creator: creators }).from(creatorPortalProfiles)
      .innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(eq(creatorPortalProfiles.id, row.mapping.creatorProfileId ?? '')).limit(1)
    if (!profile || profile.profile.archivedAt || profile.creator.archivedAt || profile.creator.employmentStatus !== 'freelance') return null
  }
  return row
}

/** Generic recovery start always creates an opaque continuation capability, including for unknown identifiers. */
export async function startRecovery(db: DbConnection, config: SupabaseRuntimeConfig, realm: AuthRealm, identifier: string, provider: Pick<RecoveryProvider, 'sendRecovery'>, now = Date.now()) {
  if (!isSelfServiceEnabled()) throw new Error('Self-service autentikasi belum diaktifkan')
  const normalized = identifier.trim().toLowerCase().slice(0, 320)
  if (!normalized || !await reserveAuthOperation(db, realm, 'recovery-start:global', now, 100) ||
    !await reserveAuthOperation(db, realm, `recovery-start:${hashCapability(normalized)}`, now, 5)) throw new Error('Terlalu banyak permintaan pemulihan')
  const token = makeRecoveryCapability()
  const expiresAt = new Date(now + RECOVERY_TTL_MS).toISOString()
  const match = await enrolledIdentity(db, config, realm, normalized)
  const attemptId = randomUUID()
  if (match?.identity.state === 'pending' && match.identity.subject) {
    const existing = (await db.select().from(iamRecoveryAttempts).where(and(eq(iamRecoveryAttempts.identityId, match.identity.id),
      eq(iamRecoveryAttempts.issuer, config.issuer), eq(iamRecoveryAttempts.realm, realm), eq(iamRecoveryAttempts.subject, match.identity.subject),
      eq(iamRecoveryAttempts.recoverableState, 'provisioned'), eq(iamRecoveryAttempts.state, 'failed'))).orderBy(desc(iamRecoveryAttempts.createdAt)).limit(1))[0]
    const mapping = (await db.select().from(iamPrincipalMappings).where(and(eq(iamPrincipalMappings.identityId, match.identity.id),
      eq(iamPrincipalMappings.organizationId, config.organizationId), eq(iamPrincipalMappings.applicationId, config.applicationId),
      eq(iamPrincipalMappings.active, true))).limit(1))[0]
    const principalId = realm === 'staff' ? mapping?.staffId : mapping?.creatorProfileId
    const principalStillActive = realm === 'staff'
      ? Boolean(principalId && (await db.select({ id: teamMembers.id }).from(teamMembers).where(and(eq(teamMembers.id, principalId), eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active'))).limit(1))[0])
      : Boolean(principalId && (await db.select({ id: creatorPortalProfiles.id }).from(creatorPortalProfiles).innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(and(
        eq(creatorPortalProfiles.id, principalId), isNull(creatorPortalProfiles.archivedAt), isNull(creators.archivedAt), eq(creators.employmentStatus, 'freelance'))).limit(1))[0])
    if (existing && mapping && principalStillActive && await reserveAuthOperation(db, realm, `recovery-send:${match.identity.id}`, now, 3)) {
      await db.insert(iamRecoveryAttempts).values({ tokenHash: hashCapability(token), attemptId, issuer: config.issuer, realm,
        identityId: match.identity.id, subject: match.identity.subject, email: match.identity.email, identityRevision: match.identity.revision,
        state: 'pending', recoverableState: 'pending', createdAt: new Date(now).toISOString(), expiresAt })
      try { await provider.sendRecovery(match.identity.email) } catch { /* Keep account existence and provider delivery generic. */ }
      return { token, expiresAt, attemptId }
    }
  }
  const eligible = match && match.identity.state === 'provisioned'
  await db.insert(iamRecoveryAttempts).values({ tokenHash: hashCapability(token), attemptId, issuer: config.issuer, realm,
    identityId: eligible ? match.identity.id : null, subject: eligible ? match.identity.subject : null,
    email: eligible ? match.identity.email : null, identityRevision: eligible ? match.identity.revision : null,
    state: eligible ? 'pending' : 'unknown', recoverableState: eligible ? match.identity.state : null,
    createdAt: new Date(now).toISOString(), expiresAt })
  if (eligible && await reserveAuthOperation(db, realm, `recovery-send:${match.identity.id}`, now, 3)) {
    try { await provider.sendRecovery(match.identity.email) } catch { /* Keep account existence and provider delivery generic. */ }
  }
  return { token, expiresAt, attemptId }
}

async function readRecoveryAttempt(db: DbConnection, token: string | undefined, now = Date.now()) {
  if (!isCapability(token, 'rc1')) return null
  return (await db.select().from(iamRecoveryAttempts).where(and(eq(iamRecoveryAttempts.tokenHash, hashCapability(token)),
    gt(iamRecoveryAttempts.expiresAt, new Date(now).toISOString()), isNull(iamRecoveryAttempts.completedAt))).limit(1))[0] ?? null
}

export async function verifyRecoveryCode(db: DbConnection, config: SupabaseRuntimeConfig, token: string | undefined, code: string,
  provider: Pick<RecoveryProvider, 'verifyEmailCode' | 'inspectProvisionedUser' | 'logout'>, now = Date.now()) {
  if (!isSelfServiceEnabled() || !token || !codePattern.test(code)) throw new Error('Kode pemulihan tidak valid')
  const attempt = await readRecoveryAttempt(db, token, now)
  if (!attempt || attempt.state !== 'pending' || !attempt.identityId || !attempt.subject || !attempt.email ||
    !attempt.identityRevision || attempt.issuer !== config.issuer || attempt.attempts >= 5) throw new Error('Kode pemulihan tidak valid')
  const [counted] = await db.update(iamRecoveryAttempts).set({ attempts: sql`${iamRecoveryAttempts.attempts} + 1` })
    .where(and(eq(iamRecoveryAttempts.tokenHash, attempt.tokenHash), eq(iamRecoveryAttempts.state, 'pending'),
      lt(iamRecoveryAttempts.attempts, 5), gt(iamRecoveryAttempts.expiresAt, new Date(now).toISOString()))).returning()
  if (!counted) throw new Error('Kode pemulihan tidak valid')
  if (!await reserveAuthOperation(db, attempt.realm as AuthRealm, `recovery-verify:${attempt.identityId}`, now, 5)) throw new Error('Batas verifikasi tercapai')

  if (!await hasEmailOwnershipProof(db, attempt.identityId)) throw new Error('Pemulihan email tidak tersedia')
  const tokens = await provider.verifyEmailCode(attempt.email, code, 'recovery')
  try {
    if (tokens.subject !== attempt.subject || !tokens.accessToken || !tokens.refreshToken) throw new Error('Bukti provider tidak cocok')
    const remote = await provider.inspectProvisionedUser(tokens.subject)
    if (remote.subject !== attempt.subject || remote.email?.trim().toLowerCase() !== attempt.email || !remote.emailConfirmedAt) throw new Error('Bukti provider tidak cocok')
    const identity = (await db.select().from(iamIdentities).where(and(eq(iamIdentities.id, attempt.identityId),
      eq(iamIdentities.issuer, config.issuer), eq(iamIdentities.subject, attempt.subject), eq(iamIdentities.email, attempt.email),
      eq(iamIdentities.realm, attempt.realm), eq(iamIdentities.state, attempt.recoverableState === 'pending' ? 'pending' : 'provisioned'), eq(iamIdentities.active, true),
      eq(iamIdentities.revision, attempt.identityRevision))).limit(1))[0]
    if (!identity) throw new Error('Identitas pemulihan berubah')
    const mapping = (await db.select().from(iamPrincipalMappings).where(and(eq(iamPrincipalMappings.identityId, identity.id),
      eq(iamPrincipalMappings.organizationId, config.organizationId), eq(iamPrincipalMappings.applicationId, config.applicationId), eq(iamPrincipalMappings.active, true))).limit(1))[0]
    if (!mapping) throw new Error('Mapping pemulihan tidak tersedia')
    const principalId = attempt.realm === 'staff' ? mapping.staffId : mapping.creatorProfileId
    const envelope: RecoveryEnvelope = { version: 1, attemptId: attempt.attemptId, tokenHash: attempt.tokenHash,
      issuer: config.issuer, realm: attempt.realm as AuthRealm, identityId: identity.id, subject: identity.subject!,
      revision: identity.revision, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken,
      accessExpiresAt: tokens.accessExpiresAt, mappingId: mapping.id, principalId: principalId ?? '', originalState: attempt.recoverableState === 'pending' ? 'pending' : 'provisioned' }
    const existingEncrypted = attempt.recoverableState === 'pending' && attempt.providerTokensEncrypted ? attempt.providerTokensEncrypted : null
    const nextEncrypted = encryptSecret(JSON.stringify(envelope))
    await db.transaction(async tx => {
      if (existingEncrypted) {
        const [consumedOld] = await tx.update(iamRecoveryAttempts).set({ state: 'completed', completedAt: new Date(now).toISOString(), providerTokensEncrypted: null })
          .where(and(eq(iamRecoveryAttempts.identityId, identity.id), eq(iamRecoveryAttempts.state, 'pending'),
            eq(iamRecoveryAttempts.recoverableState, 'pending'), eq(iamRecoveryAttempts.providerTokensEncrypted, existingEncrypted))).returning()
        if (!consumedOld) throw new Error('Bukti pemulihan lama berubah')
      }
      const [updatedAttempt] = await tx.update(iamRecoveryAttempts).set({ state: 'verified', identityRevision: identity.revision,
        recoverableState: attempt.recoverableState, providerTokensEncrypted: nextEncrypted, verifiedAt: new Date(now).toISOString() })
        .where(and(eq(iamRecoveryAttempts.tokenHash, attempt.tokenHash), eq(iamRecoveryAttempts.state, 'pending'),
          eq(iamRecoveryAttempts.attempts, counted.attempts), isNull(iamRecoveryAttempts.completedAt))).returning()
      if (!updatedAttempt) throw new Error('Pemulihan sudah berubah')
    })
    return { state: 'verified' as const }
  } catch (error) {
    await provider.logout(tokens.accessToken).catch(() => {})
    throw error
  }
}

export async function completeRecovery(db: DbConnection, config: SupabaseRuntimeConfig, token: string | undefined, password: string,
  provider: Pick<RecoveryProvider, 'changeOwnPassword' | 'logout'>, now = Date.now()) {
  if (!isSelfServiceEnabled()) throw new Error('Self-service autentikasi belum diaktifkan')
  const nextPassword = passwordSchema.parse(password)
  const attempt = await readRecoveryAttempt(db, token, now)
  if (!attempt || attempt.state !== 'verified' || !attempt.providerTokensEncrypted || !attempt.identityId || !attempt.subject ||
    !attempt.identityRevision || attempt.issuer !== config.issuer) throw new Error('Bukti pemulihan tidak tersedia')
  let proof: RecoveryEnvelope
  try { proof = JSON.parse(decryptSecret(attempt.providerTokensEncrypted)) as RecoveryEnvelope } catch { throw new Error('Bukti pemulihan tidak tersedia') }
  if (proof.version !== 1 || proof.attemptId !== attempt.attemptId || proof.tokenHash !== attempt.tokenHash || proof.issuer !== config.issuer ||
    proof.realm !== attempt.realm || proof.identityId !== attempt.identityId || proof.subject !== attempt.subject || proof.revision !== attempt.identityRevision ||
    Date.parse(proof.accessExpiresAt) <= now) throw new Error('Bukti pemulihan tidak tersedia')
  if (!proof.mappingId || !proof.principalId || !['provisioned', 'pending'].includes(proof.originalState)) throw new Error('Bukti pemulihan tidak tersedia')
  let mutationDispatched = false
  let claimedRevision: number | undefined
  try {
    const completed = await db.transaction(async tx => {
      const [mapping] = await tx.select().from(iamPrincipalMappings).where(and(eq(iamPrincipalMappings.id, proof.mappingId),
        eq(iamPrincipalMappings.identityId, attempt.identityId!), eq(iamPrincipalMappings.organizationId, config.organizationId),
        eq(iamPrincipalMappings.applicationId, config.applicationId), eq(iamPrincipalMappings.active, true))).limit(1)
      const [identity] = await tx.select().from(iamIdentities).where(and(eq(iamIdentities.id, attempt.identityId!), eq(iamIdentities.issuer, config.issuer),
        eq(iamIdentities.subject, attempt.subject!), eq(iamIdentities.realm, attempt.realm), eq(iamIdentities.state, proof.originalState),
        eq(iamIdentities.revision, attempt.identityRevision!), eq(iamIdentities.active, true))).limit(1)
      if (!mapping || !identity || !await hasEmailOwnershipProof(tx as DbConnection, identity.id)) throw new Error('Identitas pemulihan berubah')
      if (attempt.realm === 'staff') {
        const [access] = await tx.select({ staff: teamMembers, membership: iamMemberships, grant: iamGrants }).from(iamPrincipalMappings)
          .innerJoin(teamMembers, eq(teamMembers.id, iamPrincipalMappings.staffId))
          .innerJoin(iamMemberships, and(eq(iamMemberships.identityId, identity.id), eq(iamMemberships.organizationId, config.organizationId)))
          .innerJoin(iamGrants, and(eq(iamGrants.identityId, identity.id), eq(iamGrants.organizationId, config.organizationId), eq(iamGrants.applicationId, config.applicationId)))
          .where(and(eq(iamPrincipalMappings.id, mapping.id), eq(teamMembers.id, proof.principalId))).limit(1)
        if (!access || access.staff.status !== 'active' || access.staff.type !== 'human' || !access.membership.active || !access.grant.active) throw new Error('Akun tidak lagi aktif')
      } else {
        const [profile] = await tx.select({ profile: creatorPortalProfiles, creator: creators }).from(creatorPortalProfiles)
          .innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(and(eq(creatorPortalProfiles.id, proof.principalId), eq(creatorPortalProfiles.id, mapping.creatorProfileId!))).limit(1)
        if (!profile || profile.profile.archivedAt || profile.creator.archivedAt || profile.creator.employmentStatus !== 'freelance') throw new Error('Akun tidak lagi aktif')
      }
      const [claimed] = await tx.update(iamRecoveryAttempts).set({ state: 'uncertain', recoverableState: 'provisioned' })
        .where(and(eq(iamRecoveryAttempts.tokenHash, attempt.tokenHash), eq(iamRecoveryAttempts.state, 'verified'),
          eq(iamRecoveryAttempts.identityRevision, attempt.identityRevision!), isNull(iamRecoveryAttempts.completedAt))).returning()
      if (!claimed) throw new Error('Pemulihan sudah digunakan')
      const [blocked] = await tx.update(iamIdentities).set({ state: 'pending', revision: sql`${iamIdentities.revision} + 1` })
        .where(and(eq(iamIdentities.id, identity.id), eq(iamIdentities.revision, identity.revision), eq(iamIdentities.state, proof.originalState), eq(iamIdentities.active, true))).returning()
      if (!blocked) throw new Error('Identitas pemulihan berubah')
      return { revision: blocked.revision }
    })
    claimedRevision = completed.revision
    mutationDispatched = true
    const changed = await provider.changeOwnPassword(proof.accessToken, nextPassword)
    if (changed.subject !== attempt.subject) throw new Error('Bukti provider tidak cocok')
    await db.transaction(async tx => {
      const [mapping] = await tx.select().from(iamPrincipalMappings).where(and(eq(iamPrincipalMappings.id, proof.mappingId), eq(iamPrincipalMappings.identityId, attempt.identityId!),
        eq(iamPrincipalMappings.organizationId, config.organizationId), eq(iamPrincipalMappings.applicationId, config.applicationId), eq(iamPrincipalMappings.active, true))).limit(1)
      if (!mapping) throw new Error('Mapping pemulihan berubah')
      if (attempt.realm === 'staff') {
        const [member] = await tx.select({ id: teamMembers.id }).from(teamMembers).where(and(eq(teamMembers.id, proof.principalId), eq(teamMembers.status, 'active'), eq(teamMembers.type, 'human'))).limit(1)
        if (!member) throw new Error('Akun tidak lagi aktif')
      } else {
        const [profile] = await tx.select({ id: creatorPortalProfiles.id }).from(creatorPortalProfiles).innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId))
          .where(and(eq(creatorPortalProfiles.id, proof.principalId), isNull(creatorPortalProfiles.archivedAt), isNull(creators.archivedAt), eq(creators.employmentStatus, 'freelance'))).limit(1)
        if (!profile) throw new Error('Akun tidak lagi aktif')
      }
      const [restored] = await tx.update(iamIdentities).set({ state: 'provisioned' })
        .where(and(eq(iamIdentities.id, attempt.identityId!), eq(iamIdentities.subject, attempt.subject!),
          eq(iamIdentities.revision, completed.revision), eq(iamIdentities.state, 'pending'), eq(iamIdentities.active, true))).returning()
      if (!restored) throw new Error('Identitas pemulihan berubah')
      const [done] = await tx.update(iamRecoveryAttempts).set({ state: 'completed', completedAt: new Date(now).toISOString(), providerTokensEncrypted: null })
        .where(and(eq(iamRecoveryAttempts.tokenHash, attempt.tokenHash), eq(iamRecoveryAttempts.state, 'uncertain'), isNull(iamRecoveryAttempts.completedAt))).returning()
      if (!done) throw new Error('Pemulihan sudah berubah')
    })
    return { state: 'completed' as const, next: proof.realm === 'staff' ? '/login' : '/creator-space/login' }
  } catch (error) {
    if (mutationDispatched && claimedRevision !== undefined) {
      // The password may have changed even when the provider response was lost.
      // Keep access closed; a fresh verified-email attempt can recover this exact revision.
      await db.update(iamRecoveryAttempts).set({ state: 'failed', providerTokensEncrypted: null, identityRevision: claimedRevision, recoverableState: 'provisioned' })
        .where(and(eq(iamRecoveryAttempts.tokenHash, attempt.tokenHash), eq(iamRecoveryAttempts.state, 'uncertain')))
    }
    throw error
  } finally {
    await provider.logout(proof.accessToken).catch(() => {})
  }
}

export async function requestAdminRecovery(db: DbConnection, config: SupabaseRuntimeConfig, realm: AuthRealm, principalId: string,
  provider: Pick<RecoveryProvider, 'sendRecovery'>, actorStaffId: string) {
  if (!isSelfServiceEnabled()) throw new Error('Self-service autentikasi belum diaktifkan')
  await requireCompanyOwner(db, config, actorStaffId)
  let enrollment: Awaited<ReturnType<typeof enrolledIdentity>> | null = null
  if (realm === 'staff') {
    const [mapping] = await db.select().from(iamPrincipalMappings).where(and(eq(iamPrincipalMappings.staffId, principalId), eq(iamPrincipalMappings.realm, realm),
      eq(iamPrincipalMappings.organizationId, config.organizationId), eq(iamPrincipalMappings.applicationId, config.applicationId), eq(iamPrincipalMappings.active, true))).limit(1)
    if (mapping) enrollment = (await db.select({ identity: iamIdentities, mapping: iamPrincipalMappings }).from(iamIdentities)
      .innerJoin(iamPrincipalMappings, eq(iamPrincipalMappings.identityId, iamIdentities.id)).where(eq(iamIdentities.id, mapping.identityId)).limit(1))[0] ?? null
  } else {
    const [mapping] = await db.select().from(iamPrincipalMappings).where(and(eq(iamPrincipalMappings.creatorProfileId, principalId), eq(iamPrincipalMappings.realm, realm),
      eq(iamPrincipalMappings.organizationId, config.organizationId), eq(iamPrincipalMappings.applicationId, config.applicationId), eq(iamPrincipalMappings.active, true))).limit(1)
    if (mapping) enrollment = (await db.select({ identity: iamIdentities, mapping: iamPrincipalMappings }).from(iamIdentities)
      .innerJoin(iamPrincipalMappings, eq(iamPrincipalMappings.identityId, iamIdentities.id)).where(eq(iamIdentities.id, mapping.identityId)).limit(1))[0] ?? null
  }
  const current = enrollment?.identity.issuer === config.issuer && enrollment.identity.realm === realm && enrollment.identity.state === 'provisioned' &&
    enrollment.identity.active && enrollment.mapping.active && enrollment.identity.subject
    ? await enrolledIdentity(db, config, realm, enrollment.identity.username)
    : null
  if (current && enrollment && current.identity.id === enrollment.identity.id && current.mapping.id === enrollment.mapping.id) {
    if (await reserveAuthOperation(db, realm, `admin-recovery:${current.identity.id}`, Date.now(), 3)) {
      await provider.sendRecovery(current.identity.email)
    }
  }
  return { ok: true as const }
}
