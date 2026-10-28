import 'server-only'
import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } from '@/lib/auth/password-policy'
import { randomBytes, randomUUID } from 'node:crypto'
import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { composePersonName, isReservedPersonUsername, personUsernameCandidate } from './person-name'
import type { DbConnection } from '@/db'
import { businessDateToday } from '@/lib/day-window'
import { creators, creatorPortalProfiles, iamApplications, iamAudit, iamGrants, iamIdentities, iamInvitationClaimSessions, iamInvitations, iamMemberships, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { requireCompanyOwner } from './admin-access'
import type { AuthRealm } from './provider'
import type { SupabaseRuntimeConfig } from './runtime-config'
import { createInvitationRecord, hashCapability, isCapability, readInvitationClaim, reserveAuthOperation } from './invitation-store'
import { isInvitationsEnabled } from './self-service'
import { DEFAULT_PAGE_PERMISSIONS, pagePermissionsRevision, resolvePagePermissions, type PagePermissions } from '@/lib/pages'

const emailSchema = z.email().max(254)
const passwordSchema = z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH)
const validSubject = z.uuid()
const unusableLegacyPassword = () => `invite-pending-${randomBytes(32).toString('hex')}`

export type InvitationProvider = {
  provisionInvited: (input: { email: string; password: string; operationId: string }) => Promise<{ subject: string }>
  inspectProvisionedUser: (subject: string) => Promise<{ subject: string; email?: string; operationId: unknown; provisioningSource: unknown; emailOwnershipVerified: unknown }>
}

async function uniqueUsername(db: DbConnection, realm: AuthRealm, person: ReturnType<typeof composePersonName>): Promise<string> {
  for (let collision = 0; collision < 10_000; collision += 1) {
    const username = personUsernameCandidate(person, collision, randomBytes(16).toString('hex'))
    if (isReservedPersonUsername(username)) continue
    if (realm === 'staff') {
      const [team, identity] = await Promise.all([
        db.select({ id: teamMembers.id }).from(teamMembers).where(eq(teamMembers.username, username)).limit(1),
        db.select({ id: iamIdentities.id }).from(iamIdentities).where(and(eq(iamIdentities.realm, realm), eq(iamIdentities.username, username))).limit(1),
      ])
      if (!team.length && !identity.length) return username
    } else {
      const [profile, identity] = await Promise.all([
        db.select({ id: creatorPortalProfiles.id }).from(creatorPortalProfiles).where(eq(creatorPortalProfiles.username, username)).limit(1),
        db.select({ id: iamIdentities.id }).from(iamIdentities).where(and(eq(iamIdentities.realm, realm), eq(iamIdentities.username, username))).limit(1),
      ])
      if (!profile.length && !identity.length) return username
    }
  }
  throw new Error('Username tidak dapat dibuat')
}

export async function createInvitation(db: DbConnection, config: SupabaseRuntimeConfig, input: { realm: AuthRealm; inviterStaffId: string }) {
  if (!isInvitationsEnabled()) throw new Error('Self-service autentikasi belum diaktifkan')
  await requireCompanyOwner(db, config, input.inviterStaffId)
  if (!await reserveAuthOperation(db, input.realm, `invite:owner:${input.inviterStaffId}`, Date.now(), 5) ||
      !await reserveAuthOperation(db, input.realm, 'invite:global', Date.now(), 30)) throw new Error('Batas pembuatan undangan tercapai')
  return createInvitationRecord(db, config, input)
}

export async function claimInvitation(
  db: DbConnection,
  config: SupabaseRuntimeConfig,
  input: { invitationId: string; claimToken: string; firstName: string; lastName: string; email: string; password: string },
  remote: InvitationProvider,
) {
  const person = composePersonName({ firstName: input.firstName, lastName: input.lastName })
  const { firstName, lastName } = person
  const email = emailSchema.parse(input.email.trim().toLowerCase())
  if (!isCapability(input.claimToken, 'ic1')) throw new Error('Undangan tidak berlaku')
  const password = passwordSchema.parse(input.password)
  if (!isInvitationsEnabled()) throw new Error('Self-service autentikasi belum diaktifkan')
  const claimHash = hashCapability(input.claimToken)
  const [claimSession] = await db.select().from(iamInvitationClaimSessions).where(and(eq(iamInvitationClaimSessions.tokenHash, claimHash),
    eq(iamInvitationClaimSessions.invitationId, input.invitationId), gt(iamInvitationClaimSessions.expiresAt, new Date().toISOString()))).limit(1)
  if (!claimSession || claimSession.attempts >= 5) throw new Error('Undangan tidak berlaku')
  const operationId = randomUUID()
  const identityId = randomUUID()
  const mappingId = randomUUID()
  const principalId = randomUUID()
  const creatorProfileId = randomUUID()
  const username: string = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(740061)`)
    const [updatedClaim] = await tx.update(iamInvitationClaimSessions).set({ attempts: sql`${iamInvitationClaimSessions.attempts} + 1` })
      .where(and(eq(iamInvitationClaimSessions.tokenHash, claimHash), eq(iamInvitationClaimSessions.invitationId, input.invitationId),
        lt(iamInvitationClaimSessions.attempts, 5), gt(iamInvitationClaimSessions.expiresAt, new Date().toISOString()))).returning()
    if (!updatedClaim) throw new Error('Batas klaim undangan tercapai')
    const [invitation] = await tx.select().from(iamInvitations).where(and(eq(iamInvitations.id, input.invitationId),
      eq(iamInvitations.issuer, config.issuer), eq(iamInvitations.organizationId, config.organizationId),
      eq(iamInvitations.applicationId, config.applicationId), eq(iamInvitations.state, 'open'),
      isNull(iamInvitations.revokedAt), gt(iamInvitations.expiresAt, new Date().toISOString()))).limit(1)
    if (!invitation) throw new Error('Undangan tidak berlaku')
    await requireCompanyOwner(tx as DbConnection, config, invitation.inviterStaffId)
    const collisions = await tx.select({ id: iamIdentities.id }).from(iamIdentities).where(and(eq(iamIdentities.issuer, config.issuer), eq(iamIdentities.email, email))).limit(1)
    if (collisions.length) throw new Error('Email sudah terdaftar')
    const createdUsername = await uniqueUsername(tx as DbConnection, invitation.realm as AuthRealm, person)
    const claimTimestamp = new Date().toISOString()
    const principalRevision = 1
    const profileRevision = 1
    let principalSnapshot: Record<string, unknown>
    if (invitation.realm === 'staff') {
      principalSnapshot = { realm: 'staff', principalId, username: createdUsername, name: person.name, type: 'human', status: 'inactive',
        role: 'viewer', accountLevel: 'user', allowedPages: null, pagePermissions: DEFAULT_PAGE_PERMISSIONS, canManageAffiliateLinks: false, createdAt: claimTimestamp }
    } else {
      const joinDate = businessDateToday()
      principalSnapshot = { realm: 'creator', creatorId: principalId, profileId: creatorProfileId, username: createdUsername,
        name: person.name, employmentStatus: 'freelance', dateJoin: joinDate, creatorArchivedAt: claimTimestamp, profileArchivedAt: claimTimestamp,
        creatorRevision: 1, profileRevision: 1, createdAt: claimTimestamp }
    }
    await tx.insert(iamIdentities).values({ id: identityId, issuer: config.issuer, realm: invitation.realm, username: createdUsername, email, state: 'pending' })
    await tx.insert(iamProvisionOperations).values({ id: operationId, identityId, createdByStaffId: invitation.inviterStaffId })
    const [claimed] = await tx.update(iamInvitations).set({ firstName, lastName, email, state: 'claimed', claimedAt: claimTimestamp,
      identityId, operationId, claimedSessionHash: claimHash, principalRevision, profileRevision, principalSnapshot: JSON.stringify(principalSnapshot) })
      .where(and(eq(iamInvitations.id, invitation.id), eq(iamInvitations.state, 'open'), isNull(iamInvitations.revokedAt), gt(iamInvitations.expiresAt, new Date().toISOString()))).returning()
    if (!claimed) throw new Error('Undangan sudah digunakan')
    if (invitation.realm === 'staff') {
      const [staff] = await tx.insert(teamMembers).values({ id: principalId, name: person.name, firstName, lastName,
        type: 'human', status: 'inactive', username: createdUsername, passwordHash: null, role: 'viewer', accountLevel: 'user', allowedPages: null,
        pagePermissions: DEFAULT_PAGE_PERMISSIONS, canManageAffiliateLinks: false, createdAt: claimTimestamp }).returning()
      if (!staff?.creatorId) throw new Error('Identitas atribusi Staff tidak tersedia')
      await tx.update(creators).set({ firstName, lastName, dateJoin: businessDateToday(new Date(claimTimestamp)) }).where(eq(creators.id, staff.creatorId))
    } else {
      const reservedSnapshot = JSON.parse(JSON.stringify(principalSnapshot)) as { dateJoin: string; creatorArchivedAt: string; profileArchivedAt: string }
      await tx.insert(creators).values({ id: principalId, name: person.name, firstName, lastName,
        nameKey: person.name.toLowerCase(), employmentStatus: 'freelance', dateJoin: reservedSnapshot.dateJoin, archivedAt: claimTimestamp,
        createdAt: claimTimestamp, updatedAt: claimTimestamp })
      await tx.insert(creatorPortalProfiles).values({ id: creatorProfileId, creatorId: principalId, username: createdUsername,
        passwordHash: unusableLegacyPassword(), archivedAt: claimTimestamp, createdAt: claimTimestamp, updatedAt: claimTimestamp })
    }
    await tx.insert(iamPrincipalMappings).values({ id: mappingId, organizationId: config.organizationId, applicationId: config.applicationId,
      identityId, realm: invitation.realm, staffId: invitation.realm === 'staff' ? principalId : null,
      creatorProfileId: invitation.realm === 'creator' ? creatorProfileId : null, active: true })
    await tx.insert(iamAudit).values({ id: randomUUID(), identityId, actorStaffId: invitation.inviterStaffId, action: 'invitation_claimed' })
    return createdUsername
  })

  try {
    const provisioned = await remote.provisionInvited({ email, password, operationId })
    if (!validSubject.safeParse(provisioned.subject).success) throw new Error('Provider subject invalid')
    // Preserve the known UUID even if inspection, revocation or finalization fails.
    await db.update(iamProvisionOperations).set({ remoteSubject: provisioned.subject }).where(eq(iamProvisionOperations.id, operationId))
    const proof = await remote.inspectProvisionedUser(provisioned.subject)
    if (proof.subject !== provisioned.subject || proof.operationId !== operationId || proof.email?.trim().toLowerCase() !== email ||
      proof.provisioningSource !== 'invitation' || proof.emailOwnershipVerified !== false) throw new Error('Bukti provisioning undangan tidak cocok')
    await db.transaction(async (tx) => {
      const [stillValid] = await tx.select({ id: iamInvitations.id }).from(iamInvitations).where(and(eq(iamInvitations.id, input.invitationId),
        eq(iamInvitations.identityId, identityId), eq(iamInvitations.operationId, operationId), eq(iamInvitations.state, 'claimed'),
        isNull(iamInvitations.revokedAt), gt(iamInvitations.expiresAt, new Date().toISOString()))).limit(1)
      if (!stillValid) throw new Error('Undangan sudah dibatalkan')
      const [updatedIdentity] = await tx.update(iamIdentities).set({ subject: provisioned.subject })
        .where(and(eq(iamIdentities.id, identityId), eq(iamIdentities.state, 'pending'), eq(iamIdentities.active, true))).returning()
      if (!updatedIdentity) throw new Error('Identitas undangan sudah berubah')
      const [updatedOperation] = await tx.update(iamProvisionOperations).set({ remoteSubject: provisioned.subject })
        .where(and(eq(iamProvisionOperations.id, operationId), eq(iamProvisionOperations.state, 'pending'))).returning()
      if (!updatedOperation) throw new Error('Operasi undangan sudah berubah')
      await tx.insert(iamAudit).values({ id: randomUUID(), identityId, actorStaffId: null, action: 'invitation_provider_created' })
    })
    const reserved = await readInvitationClaim(db, input.claimToken, config)
    if (!reserved || reserved.invitation.claimedSessionHash !== claimHash) throw new Error('Undangan sudah berubah')
    await finalizeInvitation(db, config, reserved.invitation, provisioned.subject)
    return { state: 'completed' as const, username, identityId, operationId, next: reserved.invitation.realm === 'staff' ? '/login' : '/creator-space/login' }
  } catch {
    await db.transaction(async (tx) => {
      await tx.update(iamInvitations).set({ state: 'uncertain' }).where(and(eq(iamInvitations.id, input.invitationId), eq(iamInvitations.identityId, identityId), eq(iamInvitations.operationId, operationId), eq(iamInvitations.state, 'claimed')))
      await tx.update(iamIdentities).set({ state: 'uncertain' }).where(eq(iamIdentities.id, identityId))
      await tx.update(iamProvisionOperations).set({ state: 'uncertain' }).where(eq(iamProvisionOperations.id, operationId))
    })
    return { state: 'uncertain' as const, username, identityId, operationId }
  }
}

export async function invitationStatus(db: DbConnection, config: SupabaseRuntimeConfig, claimToken: string | undefined, now = Date.now()) {
  const row = await readInvitationClaim(db, claimToken, config, now)
  if (!row) return null
  const claimHash = hashCapability(claimToken!)
  if (row.invitation.identityId && row.invitation.claimedSessionHash !== claimHash) return null
  return { invitationId: row.invitation.id, realm: row.invitation.realm as AuthRealm, state: row.invitation.state,
    expiresAt: row.invitation.expiresAt, username: row.invitation.identityId ? (await db.select({ username: iamIdentities.username })
      .from(iamIdentities).where(eq(iamIdentities.id, row.invitation.identityId)).limit(1))[0]?.username ?? null : null }
}

async function finalizeInvitation(db: DbConnection, config: SupabaseRuntimeConfig, invitation: typeof iamInvitations.$inferSelect, subject: string) {
  if (!invitation.identityId || !invitation.operationId || !invitation.claimedSessionHash || !invitation.principalSnapshot) throw new Error('Reservasi tidak tersedia')
  const identityId = invitation.identityId
  const operationId = invitation.operationId
  const claimedSessionHash = invitation.claimedSessionHash
  const principalSnapshot = invitation.principalSnapshot
  const email = invitation.email
  const profileRevision = invitation.profileRevision
  const principalRevision = invitation.principalRevision
  const snapshot = JSON.parse(principalSnapshot) as { realm: AuthRealm; principalId?: string; creatorId?: string; profileId?: string; username: string; name: string; status?: string; role?: string; accountLevel?: string | null; type?: string; allowedPages?: string[] | null; pagePermissions?: PagePermissions; canManageAffiliateLinks?: boolean; dateJoin?: string; creatorArchivedAt?: string; profileArchivedAt?: string }
  if (!email) throw new Error('Reservasi tidak tersedia')
  await db.transaction(async (tx) => {
    await requireCompanyOwner(tx as DbConnection, config, invitation.inviterStaffId)
    const [claim] = await tx.update(iamInvitations).set({ state: 'completed', completedAt: new Date().toISOString() })
      .where(and(eq(iamInvitations.id, invitation.id), eq(iamInvitations.state, 'claimed'), eq(iamInvitations.identityId, identityId),
        eq(iamInvitations.operationId, operationId), eq(iamInvitations.claimedSessionHash, claimedSessionHash),
        isNull(iamInvitations.revokedAt), gt(iamInvitations.expiresAt, new Date().toISOString()))).returning()
    if (!claim) throw new Error('Undangan sudah berubah')
    const [mapping] = await tx.select().from(iamPrincipalMappings).where(and(eq(iamPrincipalMappings.identityId, identityId),
      eq(iamPrincipalMappings.organizationId, config.organizationId), eq(iamPrincipalMappings.applicationId, config.applicationId),
      eq(iamPrincipalMappings.realm, invitation.realm))).limit(1)
    const [currentIdentity] = await tx.select().from(iamIdentities).where(and(eq(iamIdentities.id, identityId),
      eq(iamIdentities.issuer, config.issuer), eq(iamIdentities.realm, invitation.realm), eq(iamIdentities.email, email),
      eq(iamIdentities.subject, subject), eq(iamIdentities.state, 'pending'), eq(iamIdentities.active, true))).limit(1)
    if (!mapping?.active || !currentIdentity || !mapping.identityId || !mapping.id) throw new Error('Reservasi tidak tersedia')
    if (invitation.realm === 'staff') {
      const [staff] = await tx.select().from(teamMembers).where(eq(teamMembers.id, mapping.staffId ?? '')).limit(1)
      if (!staff || !snapshot.principalId || staff.id !== snapshot.principalId || staff.type !== 'human' || staff.username !== snapshot.username ||
        staff.name !== snapshot.name || staff.status !== 'inactive' || staff.role !== 'viewer' || staff.passwordHash !== null ||
        staff.accountLevel !== (snapshot.accountLevel ?? null) || staff.allowedPages !== null || staff.canManageAffiliateLinks ||
        (snapshot.pagePermissions === undefined
          ? staff.pagePermissions !== null
          : pagePermissionsRevision(resolvePagePermissions({ role: staff.role as 'admin' | 'editor' | 'viewer', allowedPages: staff.allowedPages, pagePermissions: staff.pagePermissions as PagePermissions | null })) !==
            pagePermissionsRevision(resolvePagePermissions({ role: 'viewer', allowedPages: null, pagePermissions: snapshot.pagePermissions })))) throw new Error('Reservasi staff berubah')
    } else {
      const [profile] = await tx.select().from(creatorPortalProfiles).where(eq(creatorPortalProfiles.id, mapping.creatorProfileId ?? '')).limit(1)
      const [creator] = await tx.select().from(creators).where(eq(creators.id, profile?.creatorId ?? '')).limit(1)
      if (!profile || !creator || !snapshot.profileId || !snapshot.creatorId || profile.id !== snapshot.profileId || creator.id !== snapshot.creatorId ||
        profile.username !== snapshot.username || profile.archivedAt !== snapshot.profileArchivedAt || creator.archivedAt !== snapshot.creatorArchivedAt || creator.name !== snapshot.name ||
        creator.employmentStatus !== 'freelance' || profile.revision !== invitation.profileRevision || creator.revision !== invitation.principalRevision) {
        throw new Error('Reservasi creator berubah')
      }
    }
    const [identity] = await tx.update(iamIdentities).set({ state: 'provisioned' })
      .where(and(eq(iamIdentities.id, identityId), eq(iamIdentities.subject, subject), eq(iamIdentities.revision, currentIdentity.revision),
        eq(iamIdentities.state, 'pending'), eq(iamIdentities.active, true))).returning()
    if (!identity) throw new Error('Identitas sudah berubah')
    const [operation] = await tx.update(iamProvisionOperations).set({ state: 'provisioned', remoteSubject: subject, emailOwnershipConfirmed: false })
      .where(and(eq(iamProvisionOperations.id, operationId), eq(iamProvisionOperations.identityId, identity.id), eq(iamProvisionOperations.state, 'pending'))).returning()
    if (!operation) throw new Error('Operasi sudah berubah')
    if (invitation.realm === 'staff') {
      const [staff] = await tx.update(teamMembers).set({ status: 'active', accountLevel: snapshot.accountLevel === 'admin' ? 'admin' : 'user', pagePermissions: snapshot.pagePermissions ?? DEFAULT_PAGE_PERMISSIONS }).where(and(eq(teamMembers.id, mapping.staffId!), eq(teamMembers.status, 'inactive'),
        eq(teamMembers.role, 'viewer'), eq(teamMembers.username, snapshot.username))).returning()
      if (!staff) throw new Error('Reservasi staff berubah')
      await tx.insert(iamMemberships).values({ organizationId: config.organizationId, identityId: identity.id, role: 'member' })
      await tx.insert(iamGrants).values({ organizationId: config.organizationId, applicationId: config.applicationId, identityId: identity.id })
    } else {
      const [profile] = await tx.update(creatorPortalProfiles).set({ archivedAt: null, revision: sql`${creatorPortalProfiles.revision} + 1`, updatedAt: new Date().toISOString() })
        .where(and(eq(creatorPortalProfiles.id, snapshot.profileId!), eq(creatorPortalProfiles.revision, invitation.profileRevision!), eq(creatorPortalProfiles.archivedAt, snapshot.profileArchivedAt!))).returning()
      const [creator] = await tx.update(creators).set({ archivedAt: null, revision: sql`${creators.revision} + 1`, updatedAt: new Date().toISOString() })
        .where(and(eq(creators.id, snapshot.creatorId!), eq(creators.revision, invitation.principalRevision!), eq(creators.archivedAt, snapshot.creatorArchivedAt!))).returning()
      if (!profile || !creator) throw new Error('Reservasi creator berubah')
    }
    await tx.insert(iamAudit).values({ id: randomUUID(), identityId: identity.id, actorStaffId: invitation.inviterStaffId, action: 'invitation_completed' })
  })
}
