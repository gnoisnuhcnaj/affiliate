import { and, desc, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { contents, TEAM_MEMBER_TYPES, teamMembers, type TeamMemberType } from '@/db/schema'

export interface TeamMemberView {
  id: string
  name: string
  type: string
  status: string
  notes: string | null
  createdAt: string
}

/** All team members, newest first. */
export async function listTeamMembers(db: DbConnection): Promise<TeamMemberView[]> {
  return db.select().from(teamMembers).orderBy(desc(teamMembers.createdAt))
}

/** Active staff only — the candidate pool for Content PIC. Agents never qualify. */
export async function listStaffMembers(db: DbConnection): Promise<TeamMemberView[]> {
  return db
    .select()
    .from(teamMembers)
    .where(and(eq(teamMembers.type, 'staff'), eq(teamMembers.status, 'active')))
    .orderBy(desc(teamMembers.createdAt))
}

/** Indonesian error message, or null when the input is valid. */
export function validateTeamMember(body: { name?: string; type?: string }): string | null {
  if (!body.name?.trim()) return 'Nama wajib diisi'
  if (!(TEAM_MEMBER_TYPES as readonly string[]).includes(body.type?.trim() ?? '')) {
    return 'Tipe harus staff atau agent'
  }
  return null
}

/**
 * Create a team member. Duplicate names are allowed on purpose — real people
 * share names; attribution is by id.
 */
export async function createTeamMember(
  db: DbConnection,
  body: { name: string; type: TeamMemberType; notes?: string },
): Promise<string> {
  const id = nanoid()
  await db.insert(teamMembers).values({ id, name: body.name.trim(), type: body.type, notes: body.notes?.trim() || null })
  return id
}

export interface TeamMemberUpdates {
  name?: string
  type?: TeamMemberType
  status?: 'active' | 'inactive'
  notes?: string | null
}

/** Deactivating (status inactive) keeps the row — past attribution stays resolvable. */
export async function updateTeamMember(db: DbConnection, id: string, updates: TeamMemberUpdates): Promise<void> {
  const set: Record<string, unknown> = {}
  if (updates.name !== undefined) set.name = updates.name.trim()
  if (updates.type !== undefined) set.type = updates.type
  if (updates.status !== undefined) set.status = updates.status
  if (updates.notes !== undefined) set.notes = updates.notes?.trim() || null
  if (Object.keys(set).length === 0) return
  await db.update(teamMembers).set(set).where(eq(teamMembers.id, id))
}

/**
 * Hard delete. Refused while any Content still references the member as PIC —
 * the caller gets `usedBy` so the UI can say why. Deactivation is the soft path.
 */
export async function deleteTeamMember(db: DbConnection, id: string): Promise<{ ok: boolean; usedBy: number }> {
  const usedBy = Number(
    (
      await db
        .select({ count: sql<number>`count(*)` })
        .from(contents)
        .where(eq(contents.picId, id))
    )[0]?.count ?? 0,
  )
  if (usedBy > 0) return { ok: false, usedBy }
  await db.delete(teamMembers).where(eq(teamMembers.id, id))
  return { ok: true, usedBy: 0 }
}
