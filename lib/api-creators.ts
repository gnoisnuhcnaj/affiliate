import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { contents, creators, teamMembers, creatorPortalProfiles } from '@/db/schema'
import { validateCreator, type CreatorView } from './creators'
import { revokePrincipalSessions } from './auth/enrollment-guard'
import { composePersonName } from './auth/person-name'
import { businessDateToday } from './day-window'
function view(row: typeof creators.$inferSelect): CreatorView { return { id: row.id, name: row.name, firstName: row.firstName ?? null, lastName: row.lastName ?? null, employmentStatus: row.employmentStatus as CreatorView['employmentStatus'], dateJoin: row.dateJoin, revision: row.revision, archivedAt: row.archivedAt, source: 'legacy', selectable: false } }
export async function listCreators(db: DbConnection): Promise<CreatorView[]> {
  const [rows, staff, freelance] = await Promise.all([db.select().from(creators), db.select().from(teamMembers), db.select().from(creatorPortalProfiles)])
  const staffByCreator = new Map(staff.filter((member) => member.creatorId).map((member) => [member.creatorId, member]))
  const creatorProfilesByCreator = new Map(freelance.map((profile) => [profile.creatorId, profile]))
  return rows.map((row): CreatorView => {
    const member = staffByCreator.get(row.id), profile = creatorProfilesByCreator.get(row.id)
    if (member) return { ...view(row), name: member.name, firstName: member.firstName ?? null, lastName: member.lastName ?? null, source: 'staff', selectable: member.type === 'human' && member.status === 'active' && !row.archivedAt }
    if (profile) return { ...view(row), source: 'freelance', selectable: !profile.archivedAt && !row.archivedAt && row.employmentStatus === 'freelance' }
    return view(row)
  }).sort((a, b) => a.name.localeCompare(b.name))
}
export async function createCreator(db: DbConnection, input: { name?: string; firstName?: string; lastName?: string; employmentStatus: string; dateJoin?: string }): Promise<CreatorView> {
  const structuredName = input.firstName !== undefined || input.lastName !== undefined
    ? composePersonName({ firstName: input.firstName, lastName: input.lastName }) : null
  const name = structuredName?.name ?? input.name?.trim() ?? ''
  if (!name || name.length > 100) throw new Error('Nama wajib diisi, maksimal 100 karakter')
  const clean = validateCreator({ name, employmentStatus: input.employmentStatus, dateJoin: businessDateToday() })
  const [row] = await db.insert(creators).values({ id: nanoid(), ...clean,
    firstName: structuredName?.firstName ?? null, lastName: structuredName?.lastName ?? null,
    nameKey: clean.name.toLowerCase() }).returning()
  return view(row)
}
export async function updateCreator(db: DbConnection, id: string, input: { name?: string; firstName?: string; lastName?: string; employmentStatus?: string; dateJoin?: string; archived?: boolean; expectedRevision: number }): Promise<CreatorView> {
  if (input.dateJoin !== undefined) throw new Error('Date Join ditetapkan server dan tidak dapat diedit')
  if (input.archived === true || input.employmentStatus !== undefined) {
    const profiles = await db.select({ id: creatorPortalProfiles.id }).from(creatorPortalProfiles).where(eq(creatorPortalProfiles.creatorId, id))
    for (const profile of profiles) await revokePrincipalSessions(db, 'creator', profile.id)
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
    const [before] = await tx.select().from(creators).where(eq(creators.id, id)).limit(1)
    if (!before || before.revision !== input.expectedRevision) throw new Error('Creator sudah berubah atau tidak ditemukan')
    let structured: { firstName: string; lastName: string; name: string } | null = null
    if (input.firstName !== undefined || input.lastName !== undefined) {
      structured = composePersonName({ firstName: input.firstName ?? before.firstName, lastName: input.lastName ?? before.lastName })
    }
    const clean = validateCreator({ name: structured?.name ?? input.name ?? before.name,
      employmentStatus: input.employmentStatus ?? before.employmentStatus ?? '', dateJoin: before.dateJoin ?? '' })
    const [row] = await tx.update(creators).set({ ...clean, ...(structured ? { firstName: structured.firstName, lastName: structured.lastName } : {}),
      nameKey: clean.name.toLowerCase(), revision: before.revision + 1, updatedAt: new Date().toISOString(), ...(input.archived !== undefined ? { archivedAt: input.archived ? new Date().toISOString() : null } : {}) }).where(and(eq(creators.id, id), eq(creators.revision, input.expectedRevision))).returning()
    if (!row) throw new Error('Creator sudah berubah')
    return view(row)
  })
}
export async function validateCreatorAssignment(db: DbConnection, id: unknown, contentId?: string): Promise<string> {
  if (typeof id !== 'string' || !id.trim()) throw new Error('Creator wajib dipilih')
  const [creator] = await db.select().from(creators).where(eq(creators.id, id)).limit(1)
  if (!creator) throw new Error('Creator tidak terdaftar')
  const candidate = (await listCreators(db)).find((row) => row.id === id)
  if (!candidate?.selectable) {
    const [content] = contentId ? await db.select({ creatorId: contents.creatorId }).from(contents).where(eq(contents.id, contentId)) : []
    if (content?.creatorId !== id) throw new Error('Pilih anggota Team aktif sebagai Creator')
  }
  return id
}
export async function assignCreator(db: DbConnection, contentId: string, id: unknown): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
    const creatorId = await validateCreatorAssignment(tx as DbConnection, id, contentId)
    await tx.update(contents).set({ creatorId }).where(eq(contents.id, contentId))
  })
}
