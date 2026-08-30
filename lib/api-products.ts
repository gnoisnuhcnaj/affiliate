import { eq, inArray } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts, productAffiliateLinks, unggahanProducts } from '@/db/schema'

/**
 * How many Unggahan still market this product. Unggahan rows are historical
 * marketing facts, so a referenced product cannot be deleted (the route
 * refuses with 409) — unlike photo references, which are released on delete.
 */
export async function countUnggahanReferences(db: DbConnection, productId: string): Promise<number> {
  const rows = await db.select({ id: unggahanProducts.id }).from(unggahanProducts).where(eq(unggahanProducts.productId, productId))
  return rows.length
}

/** One product's affiliate link plus the Akun that owns it (the commission earner). */
export interface ProductAffiliateLink {
  link: string
  accountName: string
}

export type ProductAffiliateLinks = Partial<Record<'shopee' | 'tiktok', ProductAffiliateLink>>

/**
 * Affiliate links of many products in ONE query, keyed by product id.
 *
 * Fetched server-side for the list view: asking /api/products/[id]/affiliate-links
 * once per row would mean N requests per page render. Only rows with an actual
 * affiliate link are returned — a product still on its direct catalog link has
 * no entry here, which the list view renders as an empty cell.
 */
export async function affiliateLinksByProduct(
  db: DbConnection,
  productIds: string[],
): Promise<Map<string, ProductAffiliateLinks>> {
  if (productIds.length === 0) return new Map()
  const rows = await db
    .select({
      productId: productAffiliateLinks.productId,
      platform: productAffiliateLinks.platform,
      link: productAffiliateLinks.link,
      accountName: accounts.username,
    })
    .from(productAffiliateLinks)
    .innerJoin(accounts, eq(productAffiliateLinks.affiliateAccountId, accounts.id))
    .where(inArray(productAffiliateLinks.productId, productIds))

  const byProduct = new Map<string, ProductAffiliateLinks>()
  for (const row of rows) {
    if (row.platform !== 'shopee' && row.platform !== 'tiktok') continue
    const entry = byProduct.get(row.productId) ?? {}
    entry[row.platform] = { link: row.link, accountName: row.accountName }
    byProduct.set(row.productId, entry)
  }
  return byProduct
}
