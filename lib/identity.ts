import { and, eq } from 'drizzle-orm'
import { teamMembers } from '@/db/schema'
import type { DbConnection } from '@/db'
import type { TeamMemberView } from './api-team'

/**
 * Lightweight identity: after the shared dashboard password, a person picks
 * WHO they are from the active team members — attribution only, no per-person
 * permissions. Stored in its own cookie next to dash_session.
 */
export const MEMBER_COOKIE = 'dash_member'

/** The member behind an id — must exist AND be active; anything else is null. */
export async function resolveActiveMember(db: DbConnection, memberId: string | undefined | null): Promise<TeamMemberView | null> {
  if (!memberId) return null
  const row = (
    await db
      .select()
      .from(teamMembers)
      .where(and(eq(teamMembers.id, memberId), eq(teamMembers.status, 'active')))
      .limit(1)
  )[0]
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    status: row.status,
    notes: row.notes ?? null,
    createdAt: row.createdAt,
  }
}
