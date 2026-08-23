import { desc } from 'drizzle-orm'
import { NewProductDialog } from '@/components/new-product-dialog'
import { getDb } from '@/db'
import { products } from '@/db/schema'
import ProductViewSwitcher from '@/components/product-view-switcher'

export const dynamic = 'force-dynamic'

export default async function ProductsPage() {
  const db = await getDb()

  if (!db) return <div className="text-destructive">Database not available</div>

  const allProducts = await db.select().from(products).orderBy(desc(products.createdAt))
  const brandOptions = Array.from(new Set(allProducts.map(p => p.brand).filter(Boolean))).sort()
  const picOptions = Array.from(new Set(allProducts.map(p => p.picName).filter(Boolean))).sort()

  // Filter for gallery view - only products with name and brand
  const productsForGallery = allProducts.filter(p => p.name && p.brand)

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Brand Product</h2>
          <p className="text-sm text-muted-foreground">
            Master data produk per brand — foto & link affiliate sebagai bahan AI generation dan Content.
          </p>
        </div>
        <NewProductDialog picOptions={picOptions} brandOptions={brandOptions} />
      </div>

      {/* View Toggle using shadcn Tabs */}
      <ProductViewSwitcher
        productsAll={allProducts}
        productsGallery={productsForGallery}
      />
    </div>
  )
}
