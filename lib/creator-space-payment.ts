import 'server-only'
import { eq, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { memberToView } from './api-team'
import { hasPagePermission } from './pages'
import { creatorSpaceSubmissions, teamMembers } from '@/db/schema'

export async function markCreatorSpacePaid(db: DbConnection, id: string, expectedRevision: number, actorId: string) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${id}`}))`)
    const [actor] = await tx.select().from(teamMembers).where(eq(teamMembers.id, actorId)).limit(1)
    if (!actor || actor.type !== 'human' || actor.status !== 'active' || !hasPagePermission(memberToView(actor), '/creator-space', 'manage')) throw new Error('Staff pembayaran tidak aktif atau tidak berwenang')
    const [row] = await tx.select().from(creatorSpaceSubmissions).where(eq(creatorSpaceSubmissions.id, id)).limit(1)
    if (!row) throw new Error('Kiriman tidak ditemukan')
    if (row.status !== 'approved') throw new Error('Hanya kiriman Approve yang dapat ditandai PAID')
    if (row.paidAt) return { paidAt: row.paidAt }
    if (row.revision !== expectedRevision) throw new Error('Kiriman sudah berubah — muat ulang')
    const paidAt = new Date().toISOString()
    await tx.update(creatorSpaceSubmissions).set({ paidAt, paidByMemberId: actor.id, paidByName: actor.name, revision: row.revision + 1, updatedAt: paidAt }).where(eq(creatorSpaceSubmissions.id, id))
    return { paidAt }
  })
}
