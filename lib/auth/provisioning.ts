import 'server-only'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { creators, freelancerProfiles, iamAudit, iamGrants, iamIdentities, iamMemberships, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import type { AuthRealm } from './provider'
import { findPrincipalEnrollment } from './identity-store'
import { requireCompanyOwner } from './admin-access'

export type ProvisionPrincipalInput = {
  issuer: string; organizationId: string; applicationId: string; realm: AuthRealm; principalId: string
  actorStaffId: string; email: string; password: string; emailOwnershipConfirmed: boolean
}
type RemoteProvision = (input: { email: string; password: string; operationId: string; emailOwnershipConfirmed: boolean }) => Promise<{ subject: string }>
const invalid = () => new Error('Provisioning tidak diizinkan atau identitas sudah terdaftar')

/** No cross-service transaction exists. A reserved identity never falls back to
 * legacy; ambiguous remote outcomes remain blocked for explicit reconciliation.
 */
export async function provisionPrincipal(db: DbConnection, input: ProvisionPrincipalInput, remote: RemoteProvision) {
  const email = input.email.trim().toLowerCase()
  if (!z.email().safeParse(email).success || input.emailOwnershipConfirmed !== true || input.password.length < 12 || input.password.length > 256) throw invalid()
  await requireCompanyOwner(db, input, input.actorStaffId)

  let username: string | null
  if (input.realm === 'staff') {
    const [member] = await db.select().from(teamMembers).where(eq(teamMembers.id, input.principalId)).limit(1)
    if (!member || member.type !== 'human' || member.status !== 'active') throw invalid()
    username = member.username
  } else {
    const [row] = await db.select({ profile: freelancerProfiles, creator: creators }).from(freelancerProfiles)
      .innerJoin(creators, eq(creators.id, freelancerProfiles.creatorId)).where(eq(freelancerProfiles.id, input.principalId)).limit(1)
    if (!row || row.profile.archivedAt || row.creator.archivedAt || row.creator.employmentStatus !== 'freelance') throw invalid()
    username = row.profile.username
  }
  if (!username || await findPrincipalEnrollment(db, input)) throw invalid()
  const identityId = randomUUID()
  const operationId = randomUUID()
  await db.transaction(async tx => {
    await tx.insert(iamIdentities).values({ id: identityId, issuer: input.issuer, realm: input.realm, username, email })
    await tx.insert(iamPrincipalMappings).values({ id: randomUUID(), identityId, organizationId: input.organizationId, applicationId: input.applicationId,
      realm: input.realm, staffId: input.realm === 'staff' ? input.principalId : null, creatorProfileId: input.realm === 'creator' ? input.principalId : null })
    await tx.insert(iamProvisionOperations).values({ id: operationId, identityId, createdByStaffId: input.actorStaffId, emailOwnershipConfirmed: true })
    await tx.insert(iamAudit).values({ id: randomUUID(), identityId, actorStaffId: input.actorStaffId, action: 'provision_requested' })
  })
  let subject: string
  try {
    const result = await remote({ email, password: input.password, operationId, emailOwnershipConfirmed: true })
    if (!z.uuid().safeParse(result.subject).success) throw invalid()
    subject = result.subject
  } catch {
    await db.transaction(async tx => {
      await tx.update(iamIdentities).set({ state: 'uncertain' }).where(eq(iamIdentities.id, identityId))
      await tx.update(iamProvisionOperations).set({ state: 'uncertain' }).where(eq(iamProvisionOperations.id, operationId))
      await tx.insert(iamAudit).values({ id: randomUUID(), identityId, actorStaffId: input.actorStaffId, action: 'provision_uncertain' })
    })
    return { state: 'uncertain' as const, identityId, operationId }
  }
  // Preserve the returned UUID even if final local commit fails. Never delete
  // the remote user as compensation; an operator can reconcile this operation.
  await db.update(iamProvisionOperations).set({ remoteSubject: subject }).where(eq(iamProvisionOperations.id, operationId))
  await db.transaction(async tx => {
    await tx.update(iamIdentities).set({ subject, state: 'provisioned' }).where(eq(iamIdentities.id, identityId))
    await tx.update(iamProvisionOperations).set({ state: 'provisioned' }).where(eq(iamProvisionOperations.id, operationId))
    if (input.realm === 'staff') {
      await tx.insert(iamMemberships).values({ organizationId: input.organizationId, identityId })
      await tx.insert(iamGrants).values({ organizationId: input.organizationId, applicationId: input.applicationId, identityId })
    }
    await tx.insert(iamAudit).values({ id: randomUUID(), identityId, actorStaffId: input.actorStaffId, action: 'provision_completed' })
  })
  return { state: 'provisioned' as const, identityId, operationId }
}
