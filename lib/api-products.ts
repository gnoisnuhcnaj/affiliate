import { eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { unggahanProducts } from '@/db/schema'

/**
 * How many Unggahan still market this product. Unggahan rows are historical
 * marketing facts, so a referenced product cannot be deleted (the route
 * refuses with 409) — unlike photo references, which are released on delete.
 */
export async function countUnggahanReferences(db: DbConnection, productId: string): Promise<number> {
  const rows = await db.select({ id: unggahanProducts.id }).from(unggahanProducts).where(eq(unggahanProducts.productId, productId))
  return rows.length
}
