import 'server-only'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, desc, eq, gt, isNull, lt, or, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamAudit, iamGrants, iamIdentities, iamInvitationClaimSessions, iamInvitations, iamLoginLimits, iamMemberships, iamPrincipalMappings, iamProvisionOperations, teamMembers, creators, creatorPortalProfiles } from '@/db/schema'
import type { AuthRealm } from './provider'
import type { SupabaseRuntimeConfig } from './runtime-config'

export const INVITATION_TTL_MS = 24 * 60 * 60 * 1000
export const CLAIM_SESSION_TTL_MS = 30 * 60 * 1000
export const INVITATION_CLAIM_COOKIE = 'affiliate_invite_claim'
export const RECOVERY_COOKIE = 'affiliate_recovery'
export const RECOVERY_TTL_MS = 10 * 60 * 1000

export function hashCapability(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function newCapability(prefix: 'in1' | 'ic1' | 'rc1'): string {
  return `${prefix}_${randomBytes(32).toString('base64url')}`
}

export function isCapability(token: string | undefined, prefix: 'in1' | 'ic1' | 'rc1'): token is string {
  return Boolean(token && new RegExp(`^${prefix}_[A-Za-z0-9_-]{43}$`).test(token))
}

export async function createInvitationRecord(
  db: DbConnection,
  config: SupabaseRuntimeConfig,
  input: { realm: AuthRealm; inviterStaffId: string },
  now = Date.now(),
) {
  const token = newCapability('in1')
  const expiresAt = new Date(now + INVITATION_TTL_MS).toISOString()
  const [invitation] = await db.insert(iamInvitations).values({
    id: randomUUID(), tokenHash: hashCapability(token), issuer: config.issuer,
    organizationId: config.organizationId, applicationId: config.applicationId,
    realm: input.realm, inviterStaffId: input.inviterStaffId, expiresAt,
  }).returning()
  if (!invitation) throw new Error('Undangan tidak dapat dibuat')
  return { invitation, token }
}

export async function exchangeInvitationToken(db: DbConnection, token: string, config: SupabaseRuntimeConfig, now = Date.now()) {
  if (!isCapability(token, 'in1')) return null
  const timestamp = new Date(now).toISOString()
  const invitation = (await db.select().from(iamInvitations).where(and(
    eq(iamInvitations.tokenHash, hashCapability(token)), eq(iamInvitations.issuer, config.issuer),
    eq(iamInvitations.organizationId, config.organizationId), eq(iamInvitations.applicationId, config.applicationId),
    eq(iamInvitations.state, 'open'), gt(iamInvitations.expiresAt, timestamp), isNull(iamInvitations.revokedAt),
  )).limit(1))[0]
  if (!invitation || !await reserveAuthOperation(db, invitation.realm as AuthRealm, `invite-exchange:${invitation.id}`, now, 20)) return null
  const claimToken = newCapability('ic1')
  const claimHash = hashCapability(claimToken)
  const expiresAt = new Date(Math.min(now + CLAIM_SESSION_TTL_MS, Date.parse(invitation.expiresAt))).toISOString()
  const [created] = await db.insert(iamInvitationClaimSessions).values({ tokenHash: claimHash, invitationId: invitation.id, expiresAt }).returning()
  if (!created) return null
  return { token: claimToken, expiresAt, invitation }
}

export async function incrementInvitationClaimAttempt(db: DbConnection, claimToken: string, maximum = 5) {
  const [updated] = await db.update(iamInvitationClaimSessions)
    .set({ attempts: sql`${iamInvitationClaimSessions.attempts} + 1` })
    .where(and(eq(iamInvitationClaimSessions.tokenHash, hashCapability(claimToken)),
      lt(iamInvitationClaimSessions.attempts, maximum))).returning()
  return updated?.attempts ?? null
}

export async function revokeInvitationRecord(db: DbConnection, config: Pick<SupabaseRuntimeConfig, 'issuer' | 'organizationId' | 'applicationId'>, id: string, now = Date.now()) {
  return db.transaction(async tx => {
    const [row] = await tx.update(iamInvitations).set({ state: 'revoked', revokedAt: new Date(now).toISOString() })
      .where(and(eq(iamInvitations.id, id), eq(iamInvitations.issuer, config.issuer),
        eq(iamInvitations.organizationId, config.organizationId), eq(iamInvitations.applicationId, config.applicationId),
        or(eq(iamInvitations.state, 'open'), eq(iamInvitations.state, 'claimed'), eq(iamInvitations.state, 'uncertain')), isNull(iamInvitations.revokedAt))).returning()
    if (!row) return false
    await tx.delete(iamInvitationClaimSessions).where(eq(iamInvitationClaimSessions.invitationId, id))
    if (row.identityId) {
      await tx.update(iamPrincipalMappings).set({ active: false }).where(eq(iamPrincipalMappings.identityId, row.identityId))
      await tx.update(iamMemberships).set({ active: false }).where(eq(iamMemberships.identityId, row.identityId))
      await tx.update(iamGrants).set({ active: false }).where(eq(iamGrants.identityId, row.identityId))
      await tx.update(iamIdentities).set({ active: false, revision: sql`${iamIdentities.revision} + 1` }).where(eq(iamIdentities.id, row.identityId))
      await tx.update(iamProvisionOperations).set({ state: 'failed' }).where(and(eq(iamProvisionOperations.id, row.operationId ?? ''), eq(iamProvisionOperations.state, 'pending')))
      if (row.realm === 'staff') await tx.update(teamMembers).set({ status: 'inactive' }).where(eq(teamMembers.id, row.principalSnapshot ? JSON.parse(row.principalSnapshot).principalId as string : ''))
      else if (row.principalSnapshot) {
        const snapshot = JSON.parse(row.principalSnapshot) as { creatorId: string; profileId: string }
        await tx.update(creatorPortalProfiles).set({ archivedAt: new Date(now).toISOString(), revision: sql`${creatorPortalProfiles.revision} + 1` }).where(eq(creatorPortalProfiles.id, snapshot.profileId))
        await tx.update(creators).set({ archivedAt: new Date(now).toISOString(), revision: sql`${creators.revision} + 1` }).where(eq(creators.id, snapshot.creatorId))
      }
      await tx.insert(iamAudit).values({ id: randomUUID(), identityId: row.identityId, actorStaffId: null, action: 'invitation_revoked' })
    }
    return true
  })
}

export async function consumeInvitationOnProviderUncertainty(db: DbConnection, invitationId: string, identityId: string, operationId: string) {
  const [row] = await db.update(iamInvitations).set({ state: 'uncertain', identityId, operationId, claimedAt: new Date().toISOString() })
    .where(and(eq(iamInvitations.id, invitationId), eq(iamInvitations.state, 'open'), isNull(iamInvitations.revokedAt))).returning()
  return Boolean(row)
}

export async function deleteExpiredInvitationRecords(db: DbConnection, before = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString()) {
  await db.delete(iamInvitationClaimSessions).where(lt(iamInvitationClaimSessions.expiresAt, new Date().toISOString()))
  await db.delete(iamInvitations).where(and(lt(iamInvitations.expiresAt, before),
    or(eq(iamInvitations.state, 'open'), eq(iamInvitations.state, 'revoked'), eq(iamInvitations.state, 'completed'))))
}

export async function readInvitationClaim(db: DbConnection, claimToken: string | undefined, config: SupabaseRuntimeConfig, now = Date.now()) {
  if (!isCapability(claimToken, 'ic1')) return null
  const timestamp = new Date(now).toISOString()
  const [row] = await db.select({ claim: iamInvitationClaimSessions, invitation: iamInvitations })
    .from(iamInvitationClaimSessions).innerJoin(iamInvitations, eq(iamInvitations.id, iamInvitationClaimSessions.invitationId))
    .where(and(eq(iamInvitationClaimSessions.tokenHash, hashCapability(claimToken)),
      eq(iamInvitations.issuer, config.issuer), eq(iamInvitations.organizationId, config.organizationId), eq(iamInvitations.applicationId, config.applicationId),
      gt(iamInvitationClaimSessions.expiresAt, timestamp), gt(iamInvitations.expiresAt, timestamp),
      isNull(iamInvitations.revokedAt), or(eq(iamInvitations.state, 'open'), eq(iamInvitations.state, 'claimed'), eq(iamInvitations.state, 'uncertain'), eq(iamInvitations.state, 'completed'))))
    .limit(1)
  return row ?? null
}

export async function reserveAuthOperation(db: DbConnection, realm: AuthRealm, key: string, now = Date.now(), maximum = 8) {
  const timestamp = new Date(now).toISOString()
  const expiresAt = new Date(now + 15 * 60_000).toISOString()
  const hashedKey = hashCapability(`${realm}:${key}`)
  await db.delete(iamLoginLimits).where(lt(iamLoginLimits.expiresAt, timestamp))
  const [row] = await db.insert(iamLoginLimits).values({ key: hashedKey, count: 1, expiresAt })
    .onConflictDoUpdate({ target: iamLoginLimits.key, set: { count: sql`${iamLoginLimits.count} + 1` } }).returning()
  return Boolean(row && row.count <= maximum)
}

export async function listInvitationRecords(db: DbConnection, config: SupabaseRuntimeConfig) {
  return db.select({ id: iamInvitations.id, realm: iamInvitations.realm, state: iamInvitations.state,
    expiresAt: iamInvitations.expiresAt, createdAt: iamInvitations.createdAt })
    .from(iamInvitations).where(and(eq(iamInvitations.issuer, config.issuer),
      eq(iamInvitations.organizationId, config.organizationId), eq(iamInvitations.applicationId, config.applicationId)))
    .orderBy(desc(iamInvitations.createdAt)).limit(100)
}

export async function deleteInvitationClaimSessions(db: DbConnection, invitationId: string) {
  await db.delete(iamInvitationClaimSessions).where(eq(iamInvitationClaimSessions.invitationId, invitationId))
}
