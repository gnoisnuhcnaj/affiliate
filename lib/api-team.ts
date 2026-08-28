import { and, desc, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { TEAM_MEMBER_TYPES, teamMembers, type TeamMemberType } from '@/db/schema'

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

/** Active humans only — the candidate pool for Content PIC. Agents never qualify. */
export async function listHumanMembers(db: DbConnection): Promise<TeamMemberView[]> {
  return db
    .select()
    .from(teamMembers)
    .where(and(eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active')))
    .orderBy(desc(teamMembers.createdAt))
}

/** Indonesian error message, or null when the input is valid. */
export function validateTeamMember(body: { name?: string; type?: string }): string | null {
  if (!body.name?.trim()) return 'Nama wajib diisi'
  if (!(TEAM_MEMBER_TYPES as readonly string[]).includes(body.type?.trim() ?? '')) {
    return 'Tipe harus human atau agent'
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
 * Hard delete — always allowed. Library PIC is free text (contents.picName), so
 * no FK-style reference can dangle; historical attribution lives in that
 * column. Deactivation remains the soft path for "handled by" markings.
 */
export async function deleteTeamMember(db: DbConnection, id: string): Promise<{ ok: boolean; usedBy: number }> {
  await db.delete(teamMembers).where(eq(teamMembers.id, id))
  return { ok: true, usedBy: 0 }
}
