import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { creators, creatorPortalProfiles, iamAudit, iamGrants, iamIdentities, iamInvitations, iamMemberships, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { requireCompanyOwner } from './admin-access'

type ReconciliationInput = { operationId: string; subject: string; organizationId: string; applicationId: string; issuer: string; actorStaffId: string; bootstrap?: boolean }

/** Explicit UUID lookup with server-written operation proof, never email search.
 * Bootstrap bypass is permitted only by the operator-secret route, for the exact
 * reserved first-owner operation; it does not establish an ordinary app session.
 */
export async function reconcileProvisioning(db: DbConnection, input: ReconciliationInput,
  lookup: (subject: string) => Promise<{ subject: string; email?: string; operationId: unknown }>,
) {
  if (!z.uuid().safeParse(input.subject).success) throw new Error('Identitas remote tidak valid')
  const [row] = await db.select({ operation: iamProvisionOperations, identity: iamIdentities, mapping: iamPrincipalMappings })
    .from(iamProvisionOperations).innerJoin(iamIdentities, eq(iamIdentities.id, iamProvisionOperations.identityId))
    .innerJoin(iamPrincipalMappings, eq(iamPrincipalMappings.identityId, iamIdentities.id))
    .where(and(eq(iamProvisionOperations.id, input.operationId), eq(iamIdentities.issuer, input.issuer),
      eq(iamPrincipalMappings.organizationId, input.organizationId), eq(iamPrincipalMappings.applicationId, input.applicationId))).limit(1)
  if (!row || row.operation.state === 'provisioned' || row.identity.state === 'provisioned' || !row.operation.emailOwnershipConfirmed ||
    (row.operation.remoteSubject && row.operation.remoteSubject !== input.subject)) throw new Error('Operasi tidak dapat direkonsiliasi')
  const [invitation] = await db.select({ id: iamInvitations.id }).from(iamInvitations).where(eq(iamInvitations.identityId, row.identity.id)).limit(1)
  if (invitation) throw new Error('Undangan wajib diselesaikan melalui verifikasi email, bukan rekonsiliasi provisioning lama')
  let activateFreshOwner = false
  if (input.bootstrap) {
    const [actor] = await db.select().from(teamMembers).where(eq(teamMembers.id, input.actorStaffId)).limit(1)
    const [freshProof] = await db.select().from(iamAudit).where(and(eq(iamAudit.identityId, row.identity.id),
      eq(iamAudit.actorStaffId, input.actorStaffId), eq(iamAudit.action, 'fresh_owner_requested'))).limit(1)
    const [actorMapping] = await db.select().from(iamPrincipalMappings).where(eq(iamPrincipalMappings.id, row.mapping.id)).limit(1)
    const [target] = await db.select().from(teamMembers).where(eq(teamMembers.id, row.mapping.staffId ?? '')).limit(1)
    activateFreshOwner = Boolean(freshProof && actor?.status === 'inactive' && actor.passwordHash === null &&
      actor.username === row.identity.username && actorMapping?.active && row.identity.active && target?.status === 'inactive' && target.passwordHash === null)
    const owners = await db.select().from(iamMemberships).where(and(eq(iamMemberships.organizationId, input.organizationId), eq(iamMemberships.role, 'owner'))).limit(1)
    if (!actor || actor.type !== 'human' || actor.role !== 'admin' || !activateFreshOwner || owners.length ||
      row.operation.createdByStaffId !== actor.id || row.mapping.staffId !== actor.id || row.identity.realm !== 'staff') throw new Error('Pemulihan bootstrap ditolak')
  } else await requireCompanyOwner(db, input, input.actorStaffId)
  const remote = await lookup(input.subject)
  if (remote.subject !== input.subject || remote.operationId !== row.operation.id || remote.email?.trim().toLowerCase() !== row.identity.email) {
    throw new Error('Bukti operasi remote tidak cocok')
  }
  await db.transaction(async tx => {
    const connection = tx as DbConnection
    if (!input.bootstrap) await requireCompanyOwner(connection, input, input.actorStaffId)
    const [mapping] = await tx.select().from(iamPrincipalMappings).where(eq(iamPrincipalMappings.id, row.mapping.id)).limit(1)
    if (!mapping?.active || mapping.identityId !== row.identity.id) throw new Error('Reservasi sudah dicabut')
    if (row.identity.realm === 'staff') {
      const [staff] = await tx.select().from(teamMembers).where(eq(teamMembers.id, mapping.staffId ?? '')).limit(1)
      if (!staff || staff.type !== 'human' || staff.username !== row.identity.username ||
        (activateFreshOwner ? staff.status !== 'inactive' || staff.role !== 'admin' || staff.passwordHash !== null : staff.status !== 'active')) {
        throw new Error('Principal sudah berubah')
      }
    } else {
      const [target] = await tx.select({ profile: creatorPortalProfiles, creator: creators }).from(creatorPortalProfiles)
        .innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(eq(creatorPortalProfiles.id, mapping.creatorProfileId ?? '')).limit(1)
      if (!target || target.profile.archivedAt || target.creator.archivedAt || target.creator.employmentStatus !== 'freelance' || target.profile.username !== row.identity.username) {
        throw new Error('Principal sudah berubah')
      }
    }
    const [updated] = await tx.update(iamIdentities).set({ subject: input.subject, state: 'provisioned' })
      .where(and(eq(iamIdentities.id, row.identity.id), eq(iamIdentities.revision, row.identity.revision), eq(iamIdentities.state, row.identity.state), eq(iamIdentities.active, true))).returning()
    if (!updated) throw new Error('Identitas sudah berubah')
    await tx.update(iamProvisionOperations).set({ remoteSubject: input.subject, state: 'provisioned' }).where(eq(iamProvisionOperations.id, row.operation.id))
    if (row.identity.realm === 'staff') {
      await tx.insert(iamMemberships).values({ organizationId: input.organizationId, identityId: row.identity.id, role: input.bootstrap ? 'owner' : 'member' }).onConflictDoNothing()
      await tx.insert(iamGrants).values({ organizationId: input.organizationId, applicationId: input.applicationId, identityId: row.identity.id }).onConflictDoNothing()
    }
    if (activateFreshOwner) {
      const [activated] = await tx.update(teamMembers).set({ status: 'active' }).where(and(eq(teamMembers.id, input.actorStaffId),
        eq(teamMembers.status, 'inactive'), eq(teamMembers.role, 'admin'), eq(teamMembers.type, 'human'), eq(teamMembers.username, row.identity.username))).returning()
      if (!activated) throw new Error('Reservasi pengelola sudah berubah')
    }
    await tx.insert(iamAudit).values({ id: randomUUID(), identityId: row.identity.id, actorStaffId: input.actorStaffId, action: 'provision_reconciled' })
  })
  return { state: 'provisioned' as const }
}
