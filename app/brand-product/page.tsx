import { asc, desc } from 'drizzle-orm'
import { NewProductDialog } from '@/components/new-product-dialog'
import { getDb } from '@/db'
import { productPhotos, products } from '@/db/schema'
import ProductViewSwitcher from '@/components/product-view-switcher'

export const dynamic = 'force-dynamic'

export default async function ProductsPage() {
  const db = await getDb()

  if (!db) return <div className="text-destructive">Database not available</div>

  const allProducts = await db.select().from(products).orderBy(desc(products.createdAt))
  // Carousel slides = product-OWNED photos only (cover + extras registered at
  // creation, reorderable & persisted via PATCH photoOrder). Gallery photos
  // linked to a product (ADR-0001) stay Content assets — they feed identity &
  // affiliate links, but deliberately do NOT appear as product slides
  // (decision 2026-08-25): Content uploads are a separate asset pool.
  const extraFilenames: Record<string, string[]> = {}
  // Extra registration slides in the order curated at registration time —
  // they are slides 2..N right after the cover.
  const allProductPhotos = await db
    .select({ productId: productPhotos.productId, filename: productPhotos.filename })
    .from(productPhotos)
    .orderBy(asc(productPhotos.productId), asc(productPhotos.position))
  for (const pp of allProductPhotos) {
    ;(extraFilenames[pp.productId] ??= []).push(pp.filename)
  }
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
        extraFilenames={extraFilenames}
      />
    </div>
  )
}
