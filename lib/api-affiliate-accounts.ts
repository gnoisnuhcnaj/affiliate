import { and, desc, eq, ilike, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { AFFILIATE_PLATFORMS, affiliateAccounts, productAffiliateLinks, type AffiliatePlatform } from '@/db/schema'

export interface AffiliateAccountView {
  id: string
  name: string
  platform: string
  status: string
  notes: string | null
  createdAt: string
  /** How many product affiliate links this account owns (dies with the account on delete). */
  linkCount: number
}

/** All affiliate accounts with their product-link counts, newest first. */
export async function listAffiliateAccounts(db: DbConnection): Promise<AffiliateAccountView[]> {
  const all = await db.select().from(affiliateAccounts).orderBy(desc(affiliateAccounts.createdAt))
  const linkCounts = await db
    .select({ accountId: productAffiliateLinks.affiliateAccountId, count: sql<number>`count(*)` })
    .from(productAffiliateLinks)
    .groupBy(productAffiliateLinks.affiliateAccountId)
  const links = new Map(linkCounts.map((r) => [r.accountId, Number(r.count)]))
  return all.map((a) => ({ ...a, linkCount: links.get(a.id) ?? 0 }))
}

/** Indonesian error message, or null when the input is valid. */
export function validateAffiliateAccount(body: { name?: string; platform?: string }): string | null {
  const name = body.name?.trim()
  if (!name) return 'Nama wajib diisi'
  if (!(AFFILIATE_PLATFORMS as readonly string[]).includes(body.platform?.trim() ?? '')) {
    return 'Platform harus shopee atau tiktok'
  }
  return null
}

/**
 * Create an affiliate account. Dedupe is case-insensitive per program —
 * the same person registered on Shopee AND TikTok is two rows.
 * Returns the new id, or null when a duplicate exists.
 */
export async function createAffiliateAccount(
  db: DbConnection,
  body: { name: string; platform: AffiliatePlatform; notes?: string },
): Promise<string | null> {
  const duplicate = (
    await db
      .select()
      .from(affiliateAccounts)
      .where(and(ilike(affiliateAccounts.name, body.name.trim()), eq(affiliateAccounts.platform, body.platform)))
      .limit(1)
  )[0]
  if (duplicate) return null
  const id = nanoid()
  await db.insert(affiliateAccounts).values({ id, name: body.name.trim(), platform: body.platform, notes: body.notes?.trim() || null })
  return id
}

/**
 * Delete an affiliate account. Its product links cascade away with it —
 * the returned count lets the UI confirm what will be lost.
 */
export async function deleteAffiliateAccount(db: DbConnection, id: string): Promise<number> {
  const countRow = (
    await db
      .select({ count: sql<number>`count(*)` })
      .from(productAffiliateLinks)
      .where(eq(productAffiliateLinks.affiliateAccountId, id))
  )[0]
  await db.delete(affiliateAccounts).where(eq(affiliateAccounts.id, id))
  return Number(countRow?.count ?? 0)
}
