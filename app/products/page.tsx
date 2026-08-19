import { desc } from 'drizzle-orm'
import { NewProductDialog } from '@/components/new-product-dialog'
import { ProductsList } from '@/components/products-list'
import { getDb } from '@/db'
import { products } from '@/db/schema'

export const dynamic = 'force-dynamic'

export default async function ProductsPage() {
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>

  const all = await db.select().from(products).orderBy(desc(products.createdAt))
  const brandSet = new Set<string>()
  const picSet = new Set<string>()
  for (const p of all) {
    if (p.brand) brandSet.add(p.brand)
    if (p.picName) picSet.add(p.picName)
  }
  const brandOptions = Array.from(brandSet).sort()
  const picOptions = Array.from(picSet).sort()

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Produk</h2>
          <p className="text-sm text-muted-foreground">
            Registry produk brand — sumber data link affiliate saat foto masuk ke Gallery.
          </p>
        </div>
        <NewProductDialog picOptions={picOptions} brandOptions={brandOptions} />
      </div>

      <ProductsList products={all} />
    </div>
  )
}
