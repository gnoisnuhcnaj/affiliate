import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamInvitations, iamLoginChallenges, iamPrincipalMappings, iamSessions } from '@/db/schema'
import { revokeInvitationRecord } from './invitation-store'
import type { AuthRealm } from './provider'

export async function principalMappings(db: DbConnection, realm: AuthRealm, principalId: string) {
  const column = realm === 'staff' ? iamPrincipalMappings.staffId : iamPrincipalMappings.creatorProfileId
  return db.select().from(iamPrincipalMappings).where(and(eq(column, principalId), eq(iamPrincipalMappings.realm, realm)))
}

/** Archive/credential changes revoke existing app sessions permanently. Reactivating
 * a profile must not resurrect a cookie issued before its archive.
 */
export async function revokePrincipalSessions(db: DbConnection, realm: AuthRealm, principalId: string) {
  const mappings = await principalMappings(db, realm, principalId)
  for (const mapping of mappings) {
    const pendingInvitations = await db.select().from(iamInvitations).where(and(eq(iamInvitations.identityId, mapping.identityId), inArray(iamInvitations.state, ['claimed', 'uncertain'])))
    for (const invitation of pendingInvitations) {
      await revokeInvitationRecord(db, { issuer: invitation.issuer, organizationId: invitation.organizationId, applicationId: invitation.applicationId }, invitation.id)
    }
    await db.update(iamLoginChallenges).set({ consumedAt: new Date().toISOString() }).where(eq(iamLoginChallenges.mappingId, mapping.id))
    await db.update(iamSessions).set({ revokedAt: new Date().toISOString(), refreshLease: null, refreshLeaseExpiresAt: null })
      .where(eq(iamSessions.mappingId, mapping.id))
  }
}
