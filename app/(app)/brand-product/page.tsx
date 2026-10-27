import { asc, desc } from 'drizzle-orm'
import { NewProductDialog } from '@/components/new-product-dialog'
import { getDb } from '@/db'
import type { DbConnection } from '@/db'
import { productPhotos, products } from '@/db/schema'
import { memberNameMap, picDisplayName } from '@/lib/pic'
import { affiliateLinksByProduct } from '@/lib/api-products'
import { listHumanMembers } from '@/lib/api-team'
import ProductViewSwitcher from '@/components/product-view-switcher'
import { requirePageAccess, requireDashboardSession } from '@/lib/page-access'
import { hasPagePermission } from '@/lib/pages'

export const dynamic = 'force-dynamic'

export default async function ProductsPage() {
  await requirePageAccess('/brand-product')
  const member = await requireDashboardSession()
  const canEdit = hasPagePermission(member, '/brand-product', 'edit')
  const db = await getDb()

  if (!db) return <div className="text-destructive">Database not available</div>

  const typedDb = db as DbConnection

  // Products first — the affiliate-link lookup needs their ids. Everything else
  // is independent, so the rest runs concurrently instead of queueing up.
  const rows = await db.select().from(products).orderBy(desc(products.createdAt))
  const [memberNames, affiliateLinks, allProductPhotos, picMembers] = await Promise.all([
    // PIC names join live from team_members so a rename propagates here too.
    memberNameMap(typedDb),
    // Fetched once for ALL products: the list view shows them as columns, and
    // asking per product would mean one request per row.
    affiliateLinksByProduct(
      typedDb,
      rows.map((p) => p.id),
    ),
    // Carousel slides = product-OWNED photos only (cover + extras registered at
    // creation, reorderable & persisted via PATCH photoOrder). Gallery photos
    // linked to a product (ADR-0001) stay Content assets — they feed identity &
    // affiliate links, but deliberately do NOT appear as product slides
    // (decision 2026-08-25): Content uploads are a separate asset pool.
    // Ordered by productId so the grouping below stays stable.
    typedDb
      .select({ productId: productPhotos.productId, filename: productPhotos.filename })
      .from(productPhotos)
      .orderBy(asc(productPhotos.productId), asc(productPhotos.position)),
    // PIC pick pool = active human team members (not a circular name list).
    listHumanMembers(typedDb),
  ])

  const allProducts = rows.map((p) => ({
    ...p,
    picName: picDisplayName(p.picMemberId, p.picName, memberNames) ?? '',
    affiliateLinks: affiliateLinks.get(p.id),
  }))
  // Extra registration slides in the order curated at registration time —
  // they are slides 2..N right after the cover.
  const extraFilenames: Record<string, string[]> = {}
  for (const pp of allProductPhotos) {
    ;(extraFilenames[pp.productId] ??= []).push(pp.filename)
  }
  const brandOptions = Array.from(new Set(allProducts.map(p => p.brand).filter(Boolean))).sort()

  // Filter for gallery view - only products with name and brand
  const productsForGallery = allProducts.filter(p => p.name && p.brand)

  return (
    // No heading row of its own and no subtitle: the title, the view switcher,
    // the filters and "+ New Product" all share ONE control row, which
    // ProductViewSwitcher owns. The subtitle ("Master data produk per brand…")
    // was removed on request — the page name says it, and the extra line only
    // pushed the grid down.
    <div className="flex flex-col gap-6">
      <ProductViewSwitcher
        title="Brand Product"
        headerActions={canEdit ? <NewProductDialog picMembers={picMembers} brandOptions={brandOptions} /> : undefined}
        productsAll={allProducts}
        productsGallery={productsForGallery}
        extraFilenames={extraFilenames}
        picMembers={picMembers}
      />
    </div>
  )
}
