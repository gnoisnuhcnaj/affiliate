import 'server-only'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { iamApplications, iamAudit, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import type { SupabaseRuntimeConfig } from './runtime-config'

/** One-time owner enrollment. Route additionally requires an active legacy admin
 * session AND a separate operator-controlled bootstrap secret. No email adoption.
 */
export async function bootstrapCompanyOwner(db: DbConnection, config: SupabaseRuntimeConfig,
  input: { staffId: string; email: string; password: string; emailOwnershipConfirmed: boolean },
  remote: (input: { email: string; password: string; operationId: string; emailOwnershipConfirmed: boolean }) => Promise<{ subject: string }>,
) {
  const email = input.email.trim().toLowerCase()
  if (!z.email().safeParse(email).success || !input.emailOwnershipConfirmed || input.password.length < 12 || input.password.length > 256) throw new Error('Data owner tidak valid')
  const [staff] = await db.select().from(teamMembers).where(eq(teamMembers.id, input.staffId)).limit(1)
  if (!staff || staff.type !== 'human' || staff.status !== 'active' || staff.role !== 'admin' || !staff.username) throw new Error('Admin aktif diperlukan')
  const identityId = randomUUID(), mappingId = randomUUID(), operationId = randomUUID()
  await db.transaction(async tx => {
    // PK reservation is a one-time initialization lock, not an upsert/adoption.
    await tx.insert(iamOrganizations).values({ id: config.organizationId, name: 'Company' })
    await tx.insert(iamApplications).values({ id: config.applicationId, name: config.applicationId })
    await tx.insert(iamIdentities).values({ id: identityId, issuer: config.issuer, realm: 'staff', username: staff.username!, email })
    await tx.insert(iamPrincipalMappings).values({ id: mappingId, identityId, organizationId: config.organizationId, applicationId: config.applicationId, realm: 'staff', staffId: staff.id })
    await tx.insert(iamProvisionOperations).values({ id: operationId, identityId, createdByStaffId: staff.id, emailOwnershipConfirmed: true })
    await tx.insert(iamAudit).values({ id: randomUUID(), identityId, actorStaffId: staff.id, action: 'owner_bootstrap_requested' })
  })
  let subject: string
  try {
    const result = await remote({ email, password: input.password, operationId, emailOwnershipConfirmed: true })
    if (!z.uuid().safeParse(result.subject).success) throw new Error('Identitas tidak valid')
    subject = result.subject
  } catch {
    await db.transaction(async tx => {
      await tx.update(iamIdentities).set({ state: 'uncertain' }).where(eq(iamIdentities.id, identityId))
      await tx.update(iamProvisionOperations).set({ state: 'uncertain' }).where(eq(iamProvisionOperations.id, operationId))
    })
    return { state: 'uncertain' as const, identityId, operationId }
  }
  await db.update(iamProvisionOperations).set({ remoteSubject: subject }).where(eq(iamProvisionOperations.id, operationId))
  await db.transaction(async tx => {
    await tx.update(iamIdentities).set({ subject, state: 'provisioned' }).where(eq(iamIdentities.id, identityId))
    await tx.update(iamProvisionOperations).set({ state: 'provisioned' }).where(eq(iamProvisionOperations.id, operationId))
    await tx.insert(iamMemberships).values({ organizationId: config.organizationId, identityId, role: 'owner' })
    await tx.insert(iamGrants).values({ organizationId: config.organizationId, applicationId: config.applicationId, identityId })
    await tx.insert(iamAudit).values({ id: randomUUID(), identityId, actorStaffId: staff.id, action: 'owner_bootstrap_completed' })
  })
  return { state: 'provisioned' as const, identityId, operationId }
}
