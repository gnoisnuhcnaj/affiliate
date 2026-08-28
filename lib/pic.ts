import { teamMembers } from '@/db/schema'
import type { DbConnection } from '@/db'

/**
 * PIC display-name resolution for products / contents / accounts (ADR: PIC =
 * team member). Every row carries an optional picMemberId FK plus a legacy
 * free-text column (picName / pic). The FK name wins and is joined LIVE — a
 * team rename propagates everywhere instantly; the text column is only the
 * fallback for rows written before the FK existed.
 */

/** All team members as { id, name } — one query per request, cheap at team size. */
export async function memberNameMap(db: DbConnection): Promise<Map<string, string>> {
  const rows = await db.select({ id: teamMembers.id, name: teamMembers.name }).from(teamMembers)
  return new Map(rows.map((r) => [r.id, r.name]))
}

/**
 * Display name for one row: member name via FK, else the legacy text.
 * Returns '' / null as given when neither exists (caller's shape preserved).
 */
export function picDisplayName(
  memberId: string | null | undefined,
  legacyName: string | null | undefined,
  names: Map<string, string>,
): string | null {
  if (memberId) return names.get(memberId) ?? (legacyName || null)
  return legacyName || null
}
