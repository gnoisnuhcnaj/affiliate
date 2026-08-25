import { asc, desc } from 'drizzle-orm'
import { NewProductDialog } from '@/components/new-product-dialog'
import { getDb } from '@/db'
import { photos, productPhotos, products } from '@/db/schema'
import ProductViewSwitcher from '@/components/product-view-switcher'

export const dynamic = 'force-dynamic'

export default async function ProductsPage() {
  const db = await getDb()

  if (!db) return <div className="text-destructive">Database not available</div>

  const allProducts = await db.select().from(products).orderBy(desc(products.createdAt))
  // Gallery photos linked to a registry product (ADR-0001) become extra
  // carousel slots: filename list per product, oldest first (stable order).
  const allPhotos = await db
    .select({ id: photos.id, filename: photos.filename, productId: photos.productId })
    .from(photos)
    .orderBy(asc(photos.uploadedAt))
  const variantFilenames: Record<string, string[]> = {}
  // Product-OWNED extra slides (reorderable, persisted via PATCH photoOrder)
  // tracked separately from gallery-linked ones (pinned, order derived).
  const extraFilenames: Record<string, string[]> = {}
  // Extra registration slides first, in the order curated at registration
  // time — they are slides 2..N right after the cover.
  const allProductPhotos = await db
    .select({ productId: productPhotos.productId, filename: productPhotos.filename })
    .from(productPhotos)
    .orderBy(asc(productPhotos.productId), asc(productPhotos.position))
  for (const pp of allProductPhotos) {
    ;(variantFilenames[pp.productId] ??= []).push(pp.filename)
    ;(extraFilenames[pp.productId] ??= []).push(pp.filename)
  }
  // Gallery photos linked to a registry product append after them (ADR-0001).
  for (const photo of allPhotos) {
    if (!photo.productId) continue
    ;(variantFilenames[photo.productId] ??= []).push(photo.filename)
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
        variantFilenames={variantFilenames}
        extraFilenames={extraFilenames}
      />
    </div>
  )
}
