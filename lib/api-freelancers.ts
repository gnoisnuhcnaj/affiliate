import 'server-only'
import { asc, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { creators, freelancerProfiles } from '@/db/schema'
import { hashPassword, isValidPassword, isValidUsername, normalizeUsername } from './staff-auth'
import { validateCreator } from './creators'
import { formatFreelancerCode } from './freelance-types'
import { principalMappings, revokePrincipalSessions } from './auth/enrollment-guard'
export async function listFreelancers(db: DbConnection) {
  const rows = await db.select({ id: freelancerProfiles.id, freelancerNumber: freelancerProfiles.freelancerNumber, creatorId: freelancerProfiles.creatorId, dateJoin: creators.dateJoin, username: freelancerProfiles.username, name: creators.name, archivedAt: freelancerProfiles.archivedAt, creatorArchivedAt: creators.archivedAt, employmentStatus: creators.employmentStatus, revision: freelancerProfiles.revision, createdAt: freelancerProfiles.createdAt }).from(freelancerProfiles).innerJoin(creators, eq(creators.id, freelancerProfiles.creatorId)).orderBy(asc(creators.nameKey))
  return rows.map(({ freelancerNumber, ...row }) => ({ ...row, freelancerCode: formatFreelancerCode(freelancerNumber) }))
}
export async function createFreelancer(db: DbConnection, input: { name: string; dateJoin: string; username: string; password: string }) {
  const username = normalizeUsername(input.username)
  if (!isValidUsername(username) || !isValidPassword(input.password) || input.password.length > 256) throw new Error('ID login 3–20 karakter dan password minimal 8 karakter')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
    const clean = validateCreator({ name: input.name, dateJoin: input.dateJoin, employmentStatus: 'freelance' })
    const creatorId = nanoid()
    await tx.insert(creators).values({ id: creatorId, ...clean, nameKey: clean.name.toLowerCase() })
    const id = nanoid()
    await tx.insert(freelancerProfiles).values({ id, creatorId, username, passwordHash: hashPassword(input.password) })
    return { id }
  })
}
export async function updateFreelancer(db: DbConnection, id: string, input: { expectedRevision: number; username?: string; password?: string; name?: string; dateJoin?: string; archived?: boolean }) {
  const mappings = await principalMappings(db, 'creator', id)
  if (mappings.length && (input.username !== undefined || input.password !== undefined)) {
    const [current] = await db.select({ username: freelancerProfiles.username }).from(freelancerProfiles).where(eq(freelancerProfiles.id, id)).limit(1)
    if (input.password !== undefined || (input.username !== undefined && normalizeUsername(input.username) !== current?.username)) {
      throw new Error('Login sudah dikelola Auth pusat; gunakan operasi Login Auth untuk password')
    }
  }
  await revokePrincipalSessions(db, 'creator', id)
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelancer-profile:${id}`}))`)
    const [row] = await tx.select().from(freelancerProfiles).where(eq(freelancerProfiles.id, id)).limit(1)
    if (!row || row.revision !== input.expectedRevision) throw new Error('Profil sudah berubah')
    if (input.name !== undefined || input.dateJoin !== undefined) {
      const [creator] = await tx.select().from(creators).where(eq(creators.id, row.creatorId)).limit(1)
      const clean = validateCreator({ name: input.name ?? creator.name, dateJoin: input.dateJoin ?? creator.dateJoin ?? '', employmentStatus: 'freelance' })
      await tx.update(creators).set({ ...clean, nameKey: clean.name.toLowerCase(), revision: creator.revision + 1, updatedAt: new Date().toISOString() }).where(eq(creators.id, row.creatorId))
    }
    const username = input.username === undefined ? row.username : normalizeUsername(input.username)
    if (!isValidUsername(username) || (input.password !== undefined && (!isValidPassword(input.password) || input.password.length > 256))) throw new Error('ID login atau password tidak valid')
    await tx.update(freelancerProfiles).set({ username, ...(input.password !== undefined ? { passwordHash: hashPassword(input.password) } : {}), ...(input.archived !== undefined ? { archivedAt: input.archived ? new Date().toISOString() : null } : {}), sessionVersion: row.sessionVersion + 1, revision: row.revision + 1, updatedAt: new Date().toISOString() }).where(eq(freelancerProfiles.id, id))
  })
}
