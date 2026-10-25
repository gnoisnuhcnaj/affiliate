import 'server-only'
import { isValidAccountPassword } from '@/lib/auth/password-policy'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { creators, creatorPortalProfiles, iamAudit, iamGrants, iamIdentities, iamMemberships, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import type { AuthRealm } from './provider'
import { findPrincipalEnrollment } from './identity-store'
import { requireCompanyOwner } from './admin-access'

export type ProvisionPrincipalInput = {
  issuer: string; organizationId: string; applicationId: string; realm: AuthRealm; principalId: string
  actorStaffId: string; email: string; password: string; emailOwnershipConfirmed: boolean; username?: string
}
type RemoteProvision = (input: { email: string; password: string; operationId: string; emailOwnershipConfirmed: boolean }) => Promise<{ subject: string }>
type ReserveLocalPrincipal = (tx: DbConnection) => Promise<string>
const invalid = () => new Error('Provisioning tidak diizinkan atau identitas sudah terdaftar')

function validateCredentials(input: ProvisionPrincipalInput) {
  const email = input.email.trim().toLowerCase()
  if (!z.email().safeParse(email).success || input.emailOwnershipConfirmed !== true || !isValidAccountPassword(input.password)) throw invalid()
  return email
}

async function assertPrincipalEligible(db: DbConnection, input: ProvisionPrincipalInput, username: string) {
  if (input.realm === 'staff') {
    const [member] = await db.select({ username: teamMembers.username, type: teamMembers.type, status: teamMembers.status })
      .from(teamMembers).where(eq(teamMembers.id, input.principalId)).limit(1)
    if (!member || member.type !== 'human' || member.status !== 'active' || member.username !== username) throw invalid()
    return
  }
  const [row] = await db.select({ profile: creatorPortalProfiles, creator: creators }).from(creatorPortalProfiles)
    .innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(eq(creatorPortalProfiles.id, input.principalId)).limit(1)
  if (!row || row.profile.archivedAt || row.creator.archivedAt || row.creator.employmentStatus !== 'freelance' || row.profile.username !== username) throw invalid()
}

async function insertReservation(db: DbConnection, input: ProvisionPrincipalInput, identityId: string, operationId: string,
  username: string, email: string, reserveLocal: ReserveLocalPrincipal) {
  await db.transaction(async tx => {
    const connection = tx as DbConnection
    await requireCompanyOwner(connection, input, input.actorStaffId)
    const actualUsername = await reserveLocal(connection)
    if (actualUsername !== username) throw invalid()
    await assertPrincipalEligible(connection, input, username)
    if (await findPrincipalEnrollment(connection, input)) throw invalid()
    await connection.insert(iamIdentities).values({ id: identityId, issuer: input.issuer, realm: input.realm, username, email })
    await connection.insert(iamPrincipalMappings).values({ id: randomUUID(), identityId, organizationId: input.organizationId, applicationId: input.applicationId,
      realm: input.realm, staffId: input.realm === 'staff' ? input.principalId : null, creatorProfileId: input.realm === 'creator' ? input.principalId : null })
    await connection.insert(iamProvisionOperations).values({ id: operationId, identityId, createdByStaffId: input.actorStaffId, emailOwnershipConfirmed: true })
    await connection.insert(iamAudit).values({ id: randomUUID(), identityId, actorStaffId: input.actorStaffId, action: 'provision_requested' })
  })
}

async function markUncertain(db: DbConnection, input: ProvisionPrincipalInput, identityId: string, operationId: string) {
  await db.transaction(async tx => {
    const connection = tx as DbConnection
    await connection.update(iamIdentities).set({ state: 'uncertain' }).where(eq(iamIdentities.id, identityId))
    await connection.update(iamProvisionOperations).set({ state: 'uncertain' }).where(eq(iamProvisionOperations.id, operationId))
    await connection.insert(iamAudit).values({ id: randomUUID(), identityId, actorStaffId: input.actorStaffId, action: 'provision_uncertain' })
  })
}

/** Reserves the local principal and IAM identity atomically; provider I/O stays outside the transaction. */
export async function provisionNewPrincipal(db: DbConnection, input: ProvisionPrincipalInput, remote: RemoteProvision,
  reserveLocal: ReserveLocalPrincipal) {
  const email = validateCredentials(input)
  await requireCompanyOwner(db, input, input.actorStaffId)
  const identityId = randomUUID()
  const operationId = randomUUID()
  const username = input.username
  if (!username) throw invalid()
  await insertReservation(db, input, identityId, operationId, username, email, reserveLocal)

  let subject: string
  try {
    const result = await remote({ email, password: input.password, operationId, emailOwnershipConfirmed: true })
    if (!z.uuid().safeParse(result.subject).success) throw invalid()
    subject = result.subject
  } catch {
    await markUncertain(db, input, identityId, operationId)
    return { state: 'uncertain' as const, identityId, operationId }
  }

  // Retain a returned UUID before finalization can fail; recovery verifies this exact subject.
  await db.update(iamProvisionOperations).set({ remoteSubject: subject }).where(eq(iamProvisionOperations.id, operationId))
  try {
    await db.transaction(async tx => {
      const connection = tx as DbConnection
      await requireCompanyOwner(connection, input, input.actorStaffId)
      await assertPrincipalEligible(connection, input, username ?? '')
      const enrollment = await findPrincipalEnrollment(connection, input)
      if (!enrollment || !enrollment.mapping.active || !enrollment.identity.active || enrollment.identity.state !== 'pending') throw invalid()
      await connection.update(iamIdentities).set({ subject, state: 'provisioned' }).where(eq(iamIdentities.id, identityId))
      await connection.update(iamProvisionOperations).set({ state: 'provisioned' }).where(eq(iamProvisionOperations.id, operationId))
      if (input.realm === 'staff') {
        await connection.insert(iamMemberships).values({ organizationId: input.organizationId, identityId })
        await connection.insert(iamGrants).values({ organizationId: input.organizationId, applicationId: input.applicationId, identityId })
      }
      await connection.insert(iamAudit).values({ id: randomUUID(), identityId, actorStaffId: input.actorStaffId, action: 'provision_completed' })
    })
  } catch {
    await markUncertain(db, input, identityId, operationId)
    return { state: 'uncertain' as const, identityId, operationId }
  }
  return { state: 'provisioned' as const, identityId, operationId }
}
