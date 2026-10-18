import 'server-only'
import { eq, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { creators, contents, freelancerProfiles, freelanceSubmissions, teamMembers } from '@/db/schema'
import { revokePrincipalSessions } from './auth/enrollment-guard'

export async function legacyCreatorOptions(db: DbConnection) {
  const [people, staff, profiles, contentRows, submissions] = await Promise.all([
    db.select().from(creators), db.select().from(teamMembers), db.select().from(freelancerProfiles),
    db.select({ creatorId: contents.creatorId }).from(contents), db.select({ creatorId: freelanceSubmissions.creatorId }).from(freelanceSubmissions),
  ])
  const linked = new Set([...staff.map((row) => row.creatorId), ...profiles.map((row) => row.creatorId)])
  return {
    creators: people.filter((row) => !linked.has(row.id)).map((row) => ({ id: row.id, name: row.name, contentCount: contentRows.filter((item) => item.creatorId === row.id).length, submissionCount: submissions.filter((item) => item.creatorId === row.id).length })),
    targets: [...staff.filter((row) => row.type === 'human' && row.status === 'active').map((row) => ({ id: row.id, name: row.name, kind: 'staff' as const })), ...profiles.filter((row) => !row.archivedAt && !submissions.some((item) => item.creatorId === row.creatorId)).map((row) => ({ id: row.id, name: people.find((person) => person.id === row.creatorId)?.name ?? row.username, kind: 'freelance' as const }))],
  }
}

export async function linkLegacyCreator(db: DbConnection, creatorId: string, targetId: string, kind: 'staff' | 'freelance') {
  if (kind === 'freelance') await revokePrincipalSessions(db, 'creator', targetId)
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
    const options = await legacyCreatorOptions(tx as DbConnection)
    const target = options.targets.find((row) => row.id === targetId && row.kind === kind)
    const [creator] = await tx.select().from(creators).where(eq(creators.id, creatorId)).limit(1)
    if (!target || !creator || creator.archivedAt || !options.creators.some((row) => row.id === creatorId)) throw new Error('Hubungan sudah berubah atau Creator tidak tersedia')
    if (kind === 'staff') {
      await tx.update(teamMembers).set({ creatorId }).where(eq(teamMembers.id, targetId))
    } else {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelancer-profile:${targetId}`}))`)
      const [profile] = await tx.select().from(freelancerProfiles).where(eq(freelancerProfiles.id, targetId)).limit(1)
      const history = await tx.select({ id: freelanceSubmissions.id }).from(freelanceSubmissions).where(eq(freelanceSubmissions.freelancerProfileId, targetId)).limit(1)
      if (!profile || history.length || creator.employmentStatus !== 'freelance') throw new Error('Profil dengan riwayat tidak dapat dipindahkan; pilih Creator Freelance')
      await tx.update(freelancerProfiles).set({ creatorId, revision: profile.revision + 1, sessionVersion: profile.sessionVersion + 1 }).where(eq(freelancerProfiles.id, targetId))
    }
  })
}
