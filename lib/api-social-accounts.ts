import { and, desc, eq, ilike } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { HANDLED_BY, SOCIAL_PLATFORMS, socialAccounts, unggahans, type SocialPlatform } from '@/db/schema'

export interface SocialAccountView {
  id: string
  name: string
  platform: string
  handledBy: string
  status: string
  notes: string | null
  createdAt: string
}

/** All Akun Sosmed, newest first. */
export async function listSocialAccounts(db: DbConnection): Promise<SocialAccountView[]> {
  return db.select().from(socialAccounts).orderBy(desc(socialAccounts.createdAt))
}

/** Indonesian error message, or null when the input is valid. */
export function validateSocialAccount(body: {
  name?: string
  platform?: string
  handledBy?: string
}): string | null {
  if (!body.name?.trim()) return 'Nama wajib diisi'
  if (!(SOCIAL_PLATFORMS as readonly string[]).includes(body.platform?.trim() ?? '')) {
    return 'Platform harus threads, facebook, instagram, tiktok, atau shopee'
  }
  if (!(HANDLED_BY as readonly string[]).includes(body.handledBy?.trim() ?? '')) {
    return 'Penangan harus agent atau staff'
  }
  return null
}

/**
 * Create an Akun Sosmed. Dedupe is case-insensitive per platform — the same
 * handle on two platforms is two rows.
 * Returns the new id, or null when a duplicate exists.
 */
export async function createSocialAccount(
  db: DbConnection,
  body: { name: string; platform: SocialPlatform; handledBy: 'agent' | 'staff'; notes?: string },
): Promise<string | null> {
  const duplicate = (
    await db
      .select()
      .from(socialAccounts)
      .where(and(ilike(socialAccounts.name, body.name.trim()), eq(socialAccounts.platform, body.platform)))
      .limit(1)
  )[0]
  if (duplicate) return null
  const id = nanoid()
  await db.insert(socialAccounts).values({
    id,
    name: body.name.trim(),
    platform: body.platform,
    handledBy: body.handledBy,
    notes: body.notes?.trim() || null,
  })
  return id
}

export interface SocialAccountUpdates {
  name?: string
  platform?: SocialPlatform
  handledBy?: 'agent' | 'staff'
  status?: 'active' | 'paused'
  notes?: string | null
}

export async function updateSocialAccount(db: DbConnection, id: string, updates: SocialAccountUpdates): Promise<void> {
  const set: Record<string, unknown> = {}
  if (updates.name !== undefined) set.name = updates.name.trim()
  if (updates.platform !== undefined) set.platform = updates.platform
  if (updates.handledBy !== undefined) set.handledBy = updates.handledBy
  if (updates.status !== undefined) set.status = updates.status
  if (updates.notes !== undefined) set.notes = updates.notes?.trim() || null
  if (Object.keys(set).length === 0) return
  await db.update(socialAccounts).set(set).where(eq(socialAccounts.id, id))
}

/**
 * Delete an Akun Sosmed. Refused while any Unggahan still references it —
 * `usedBy` carries the count so the UI can explain the refusal.
 */
export async function deleteSocialAccount(db: DbConnection, id: string): Promise<{ ok: boolean; usedBy: number }> {
  const usedBy = (await db.select({ id: unggahans.id }).from(unggahans).where(eq(unggahans.socialAccountId, id))).length
  if (usedBy > 0) return { ok: false, usedBy }
  await db.delete(socialAccounts).where(eq(socialAccounts.id, id))
  return { ok: true, usedBy: 0 }
}
