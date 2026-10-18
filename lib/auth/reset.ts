import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamAudit, iamIdentities } from '@/db/schema'
import { requireCompanyOwner } from './admin-access'
import { findPrincipalEnrollment } from './identity-store'
import type { AuthRealm } from './provider'
import type { ApplicationScope } from './application-access'

export async function resetEnrolledPassword(
  db: DbConnection,
  input: ApplicationScope & { issuer: string; actorStaffId: string; realm: AuthRealm; principalId: string; password: string },
  remote: (subject: string, password: string) => Promise<void>,
) {
  if (input.password.length < 12 || input.password.length > 256) throw new Error('Password minimal 12 karakter')
  await requireCompanyOwner(db, input, input.actorStaffId)
  const enrollment = await findPrincipalEnrollment(db, input)
  if (!enrollment || enrollment.identity.issuer !== input.issuer || !enrollment.identity.subject || !enrollment.identity.active || !enrollment.mapping.active) throw new Error('Identitas tidak tersedia untuk reset')
  // Resetting the only owner would invalidate the authority needed to recover
  // an ambiguous provider response. Self-reset needs a separate recovery flow.
  if (input.realm === 'staff' && enrollment.mapping.staffId === input.actorStaffId) throw new Error('Reset diri sendiri memerlukan prosedur pemulihan operator')
  const identity = enrollment.identity
  if (identity.state !== 'provisioned') {
    const [resetProof] = await db.select().from(iamAudit).where(and(eq(iamAudit.identityId, identity.id), eq(iamAudit.action, 'reset_uncertain'))).limit(1)
    if (identity.state !== 'uncertain' || !resetProof) throw new Error('Identitas tidak tersedia untuk reset')
    // Password replacement at an already proven UUID is idempotent in identity
    // selection, unlike account creation. A new explicit reset still needs owner
    // authority; this never retries create or adopts an account by email.
  }
  const [claimed] = await db.update(iamIdentities).set({ revision: sql`${iamIdentities.revision} + 1`, state: 'pending' })
    .where(and(eq(iamIdentities.id, identity.id), eq(iamIdentities.revision, identity.revision), eq(iamIdentities.state, identity.state))).returning()
  if (!claimed) throw new Error('Identitas sudah berubah')
  await db.insert(iamAudit).values({ id: randomUUID(), identityId: identity.id, actorStaffId: input.actorStaffId, action: 'reset_requested' })
  let state: 'provisioned' | 'uncertain' = 'provisioned'
  try { await remote(identity.subject!, input.password) } catch { state = 'uncertain' }
  await db.update(iamIdentities).set({ state }).where(and(eq(iamIdentities.id, identity.id), eq(iamIdentities.revision, claimed.revision)))
  await db.insert(iamAudit).values({ id: randomUUID(), identityId: identity.id, actorStaffId: input.actorStaffId, action: `reset_${state}` })
  return { state }
}
