import { and, eq } from 'drizzle-orm'
import { teamMembers } from '@/db/schema'
import type { DbConnection } from '@/db'
import { memberColumns, memberToView } from './api-team'
import type { TeamMemberView } from './api-team'

/**
 * Legacy identity resolver — still used by PIC validation (unggahan routes).
 * Since ADR-0010 the login itself identifies the member; this no longer reads
 * a separate cookie.
 */
export const MEMBER_COOKIE = 'dash_member'

/** The member behind an id — must exist AND be active; anything else is null. */
export async function resolveActiveMember(db: DbConnection, memberId: string | undefined | null): Promise<TeamMemberView | null> {
  if (!memberId) return null
  const row = (
    await db
      .select(memberColumns)
      .from(teamMembers)
      .where(and(eq(teamMembers.id, memberId), eq(teamMembers.status, 'active')))
      .limit(1)
  )[0]
  return row ? memberToView(row) : null
}
