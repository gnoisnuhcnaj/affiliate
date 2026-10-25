import 'server-only'
import { isValidAccountPassword } from '@/lib/auth/password-policy'
import { randomUUID } from 'node:crypto'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { creators, creatorPortalProfiles, iamAudit, iamGrants, iamIdentities, iamSessions, teamMembers } from '@/db/schema'
import { requireCompanyOwner } from './admin-access'
import { findPrincipalEnrollment } from './identity-store'
import type { AuthRealm } from './provider'
import type { ApplicationScope } from './application-access'

export async function resetEnrolledPassword(
  db: DbConnection,
  input: ApplicationScope & { issuer: string; actorStaffId: string; realm: AuthRealm; principalId: string; password: string },
  remote: (subject: string, password: string) => Promise<void>,
) {
  if (!isValidAccountPassword(input.password)) throw new Error('Password minimal 6 karakter')
  await requireCompanyOwner(db, input, input.actorStaffId)
  const enrollment = await findPrincipalEnrollment(db, input)
  if (!enrollment || enrollment.identity.issuer !== input.issuer || !enrollment.identity.subject || !enrollment.identity.active || !enrollment.mapping.active) throw new Error('Identitas tidak tersedia untuk reset')
  // Resetting the only owner would invalidate the authority needed to recover
  // an ambiguous provider response. Self-reset needs a separate recovery flow.
  if (input.realm === 'staff' && enrollment.mapping.staffId === input.actorStaffId) throw new Error('Reset diri sendiri memerlukan prosedur pemulihan operator')
  if (enrollment.identity.realm !== input.realm) throw new Error('Realm identitas tidak cocok')
  if (input.realm === 'staff') {
    const [member] = await db.select().from(teamMembers).where(and(eq(teamMembers.id, input.principalId), eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active')))
    const [grant] = await db.select().from(iamGrants).where(and(eq(iamGrants.identityId, enrollment.identity.id), eq(iamGrants.organizationId, input.organizationId), eq(iamGrants.applicationId, input.applicationId), eq(iamGrants.active, true)))
    if (!member || !grant) throw new Error('Staff tidak aktif atau tidak memiliki akses aplikasi')
  } else {
    const [profile] = await db.select().from(creatorPortalProfiles).innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(and(eq(creatorPortalProfiles.id, input.principalId), isNull(creatorPortalProfiles.archivedAt), isNull(creators.archivedAt), eq(creators.employmentStatus, 'freelance')))
    if (!profile) throw new Error('Creator tidak aktif')
  }
  const identity = enrollment.identity
  if (identity.state !== 'provisioned') {
    const [resetProof] = await db.select().from(iamAudit).where(and(eq(iamAudit.identityId, identity.id), eq(iamAudit.action, 'reset_uncertain'))).limit(1)
    if (identity.state !== 'uncertain' || !resetProof) throw new Error('Identitas tidak tersedia untuk reset')
    // Password replacement at an already proven UUID is idempotent in identity
    // selection, unlike account creation. A new explicit reset still needs owner
    // authority; this never retries create or adopts an account by email.
  }
  const claimed = await db.transaction(async (tx) => {
    const [row] = await tx.update(iamIdentities).set({ revision: sql`${iamIdentities.revision} + 1`, state: 'pending' })
      .where(and(eq(iamIdentities.id, identity.id), eq(iamIdentities.revision, identity.revision), eq(iamIdentities.state, identity.state))).returning()
    if (!row) throw new Error('Identitas sudah berubah')
    await tx.update(iamSessions).set({ revokedAt: new Date().toISOString(), refreshLease: null, refreshLeaseExpiresAt: null }).where(eq(iamSessions.mappingId, enrollment.mapping.id))
    await tx.insert(iamAudit).values({ id: randomUUID(), identityId: identity.id, actorStaffId: input.actorStaffId, action: 'reset_requested' })
    return row
  })
  let state: 'provisioned' | 'uncertain' = 'provisioned'
  try { await remote(identity.subject!, input.password) } catch { state = 'uncertain' }
  await db.transaction(async (tx) => {
    const rows = await tx.update(iamIdentities).set({ state }).where(and(eq(iamIdentities.id, identity.id), eq(iamIdentities.revision, claimed.revision), eq(iamIdentities.state, 'pending'))).returning()
    if (rows.length !== 1) throw new Error('Hasil reset berubah; perlu pemeriksaan')
    await tx.insert(iamAudit).values({ id: randomUUID(), identityId: identity.id, actorStaffId: input.actorStaffId, action: `reset_${state}` })
  })
  return { state }
}
