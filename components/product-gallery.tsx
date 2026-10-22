'use client'

import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { InView } from '@/components/core/in-view'
import { type ProductForCarousel } from './product-carousel-modal'
import { ProductCarouselMorph } from './product-carousel-morph'
import { ProductRegistryDrawer } from './product-registry-drawer'
import { type PicMemberOption } from './content-upload-sheet'
import type { ProductAffiliateLinks } from '@/lib/api-products'
import { FreshnessBadge, useBusinessNow } from './use-business-now'
import { freshnessLabel } from '@/lib/day-window'
import { BADGE_SIZE, CORNER_INSET, OVERLAY_INSET } from './content-grid'

export interface ProductForGallery {
  id: string
  brand: string
  name: string
  photoFilename?: string | null
  shopeeLink: string
  tiktokLink?: string | null
  picName?: string | null
  picMemberId?: string | null
  createdAt: string
  /** Per-platform affiliate link + owning Akun; absent until one is registered. */
  affiliateLinks?: ProductAffiliateLinks
}

// Entrance stagger for the grid, applied to each card via variant propagation
// from the InView parent (same recipe as the Content gallery).
const CARD_VARIANTS = {
  hidden: { opacity: 0, scale: 0.95, filter: 'blur(6px)' },
  visible: { opacity: 1, scale: 1, filter: 'blur(0px)' },
}

// Gallery view on Brand Product — same visual language and morphing-carousel
// interaction as the Content page's gallery: a photo card IS its morph dialog,
// expanding into the 9:16 carousel whose Edit button opens the registry
// drawer. Cards without a photo keep opening the read-only drawer directly.
export function ProductGallery({
  products,
  extraFilenames,
  picMembers,
}: {
  products: ProductForGallery[]
  /** Product-OWNED extra slides per product id (reorderable via PATCH photoOrder). */
  extraFilenames: Record<string, string[]>
  /** Active human team members — fed to the edit drawer's PIC Select. */
  picMembers: PicMemberOption[]
}) {
  const [selectedProduct, setSelectedProduct] = useState<ProductForGallery | null>(null)

  // Brand options for the edit drawer. Memoized: it was rebuilt inline on every
  // render (both drawer call sites) while it only changes with the product list.
  const brandOptions = useMemo(
    () => Array.from(new Set(products.map((p) => p.brand).filter(Boolean))).sort(),
    [products],
  )
  // Null until the client settles "today" — see useBusinessNow.
  const now = useBusinessNow()

  // Carousel slides: products WITH a photo only — the card renders /photos/{key}.
  // Extra slots are product-owned photos only (see page.tsx).
  const carouselItems = useMemo<ProductForCarousel[]>(
    () =>
      products
        .filter((p) => p.photoFilename)
        .map((p) => ({
          id: p.id,
          filename: p.photoFilename as string,
          extraFilenames: extraFilenames[p.id] ?? [],
          jenis: 'single_photo' as const,
          judul: null,
          picName: p.picName ?? '',
          picMemberId: p.picMemberId ?? null,
          uploadedAt: p.createdAt,
          // A registry item IS one (primary) product — snapshot mirrors it.
          productName: p.name,
          brand: p.brand,
          products: [
            {
              productId: p.id,
              productName: p.name,
              brand: p.brand,
              shopeeLink: p.shopeeLink,
              tiktokLink: p.tiktokLink ?? null,
              affiliateLink: p.shopeeLink,
            },
          ],
        })),
    [products, extraFilenames],
  )

  // Card → its slide position inside the filtered carousel items.
  const slideIndexById = useMemo(() => {
    const byId = new Map<string, number>()
    carouselItems.forEach((item, index) => byId.set(item.id, index))
    return byId
  }, [carouselItems])

  // Age badge per product id, recomputed whenever "today" settles or rolls over.
  const freshnessById = useMemo(() => {
    const byId = new Map<string, string>()
    for (const p of products) {
      const label = freshnessLabel(p.createdAt, now)
      if (label) byId.set(p.id, label)
    }
    return byId
  }, [products, now])

  return (
    <>
      <InView
        viewOptions={{ once: true, margin: '0px 0px -80px 0px' }}
        variants={{
          hidden: { opacity: 0 },
          visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
        }}
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {products.map((product) => {
            const freshness = freshnessById.get(product.id)
            return product.photoFilename ? (
              // Each photo card IS its morph dialog: clicking expands it into
              // the carousel starting at that product's slide.
              <ProductCarouselMorph
                key={product.id}
                products={carouselItems}
                initialIndex={slideIndexById.get(product.id) ?? 0}
                overlay="product"
                // Registry surface: Edit opens the side panel beside the photo.
                registryEdit={{ brandOptions, picMembers }}
                cardVariants={CARD_VARIANTS}
                // `@container/card` matches the /content card: `BADGE_SIZE`
                // (imported from content-grid) sizes itself against the CARD's
                // width, not the viewport — the same page shows this grid and
                // the narrower Workspace pane at once, so only the card can
                // tell them apart.
                cardClassName="group relative overflow-hidden rounded-[20px] border bg-card text-left @container/card"
                card={
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/photos/${product.photoFilename}`}
                      alt="Foto produk"
                      loading="lazy"
                      decoding="async"
                      className="aspect-[4/5] w-full object-cover"
                    />
                    {/* Age, top-right — the SAME corner and the same pill as the
                        /content card (`CardOverlay` in content-grid.tsx). It
                        used to sit inline beside the brand under the photo,
                        which put two different vocabularies on one card: a
                        corner badge here, an inline one there, for the same
                        fact. Corners also survive truncation, so the brand no
                        longer competes with the badge for width. */}
                    <div className={`absolute flex ${CORNER_INSET}`}>
                      <FreshnessBadge label={freshness ?? null} className={BADGE_SIZE} />
                    </div>
                    {/* Overlay gradient for better text readability */}
                    <div className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent ${OVERLAY_INSET}`}>
                      {/* Same two-line recipe as the /content grid (CardOverlay
                          in content-grid.tsx): a leading medium label over a
                          smaller dimmed subtitle, both truncated. */}
                      <span
                        className="block truncate text-sm font-medium text-white drop-shadow-md"
                        title={product.name}
                      >
                        {product.name}
                      </span>
                      {/* Brand keeps the row to itself now that the age pill has
                          moved to the corner — the full width for a long name. */}
                      {product.brand && (
                        <span
                          className="block truncate text-xs text-white/75 drop-shadow-md"
                          title={product.brand}
                        >
                          {product.brand}
                        </span>
                      )}
                    </div>
                  </>
                }
                renderDrawer={(product, open, onDrawerClose) => (
                  <ProductRegistryDrawer
                    product={{
                      id: product.id,
                      productName: product.productName,
                      brand: product.brand,
                      picName: product.picName,
                      picMemberId: product.picMemberId ?? null,
                      // The registry item IS the primary product row.
                      affiliateLink: product.products[0]?.affiliateLink ?? '',
                      shopeeLink: product.products[0]?.shopeeLink ?? '',
                      tiktokLink: product.products[0]?.tiktokLink ?? null,
                      uploadedAt: product.uploadedAt,
                    }}
                    open={open}
                    onClose={onDrawerClose}
                    brandOptions={brandOptions}
                    picMembers={picMembers}
                  />
                )}
              />
            ) : (
              // Fallback card without image — opens the read-only drawer directly
              <motion.button
                key={product.id}
                type="button"
                onClick={() => setSelectedProduct(product)}
                className="group relative overflow-hidden rounded-[20px] border bg-card text-left"
                variants={CARD_VARIANTS}
              >
                <div className="flex aspect-[4/5] flex-col items-center justify-center gap-1 bg-muted/50 p-4 text-center">
                  <div className="text-3xl font-bold text-muted-foreground">
                    {product.brand?.charAt(0).toUpperCase()}
                  </div>
                  <span className="line-clamp-2 text-sm font-medium" title={product.name}>
                    {product.name}
                  </span>
                  {product.brand && <span className="text-xs text-muted-foreground">{product.brand}</span>}
                </div>
              </motion.button>
            )
          })}
        </div>
      </InView>

      {/* Read-only detail drawer for products without a photo */}
      {selectedProduct && !selectedProduct.photoFilename && (
        <ProductRegistryDrawer
          product={{
            id: selectedProduct.id,
            productName: selectedProduct.name,
            brand: selectedProduct.brand,
            picName: selectedProduct.picName ?? '',
            picMemberId: selectedProduct.picMemberId ?? null,
            affiliateLink: selectedProduct.shopeeLink,
            shopeeLink: selectedProduct.shopeeLink,
            tiktokLink: selectedProduct.tiktokLink ?? null,
            uploadedAt: selectedProduct.createdAt,
          }}
          open
          onClose={() => setSelectedProduct(null)}
          brandOptions={brandOptions}
          picMembers={picMembers}
        />
      )}
    </>
  )
}
