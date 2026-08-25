'use client'

import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { InView } from '@/components/core/in-view'
import {
  ProductCarouselModal,
  type ProductForCarousel,
} from './product-carousel-modal'
import { ProductRegistryDrawer } from './product-registry-drawer'

export interface ProductForGallery {
  id: string
  brand: string
  name: string
  photoFilename?: string | null
  shopeeLink: string
  tiktokLink?: string | null
  picName?: string | null
  createdAt: string
}

// Gallery view on Brand Product — adopts the Content page's visual language
// verbatim: 20px-radius thumbnails with the bottom gradient overlay, and a
// click opens the same 9:16 ProductCarouselModal (whose Edit button opens
// the drawer). Registry products have no photo-level fields, so the drawer
// is the read-only registry variant.
export function ProductGallery({
  products,
  variantFilenames,
  extraFilenames,
}: {
  products: ProductForGallery[]
  /** Extra carousel photo slots per product id (gallery photos linked via productId). */
  variantFilenames: Record<string, string[]>
  /** Product-OWNED extra slides per product id (the reorderable subset). */
  extraFilenames: Record<string, string[]>
}) {
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0)
  const [showCarousel, setShowCarousel] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<ProductForGallery | null>(null)

  // Carousel slides: products WITH a photo only — the card renders /photos/{key}.
  // Each product's linked gallery photos join as extra slots of the same slide.
  const carouselItems = useMemo<ProductForCarousel[]>(
    () =>
      products
        .filter((p) => p.photoFilename)
        .map((p) => ({
          id: p.id,
          filename: p.photoFilename as string,
          variantFilenames: variantFilenames[p.id] ?? [],
          extraFilenames: extraFilenames[p.id] ?? [],
          affiliateLink: p.shopeeLink,
          productName: p.name,
          brand: p.brand,
          picName: p.picName ?? '',
          productId: p.id,
          shopeeLink: p.shopeeLink,
          tiktokLink: p.tiktokLink ?? null,
          comment: null,
          uploadedAt: p.createdAt,
        })),
    [products, variantFilenames, extraFilenames],
  )

  const openCarousel = (product: ProductForGallery) => {
    const index = carouselItems.findIndex((p) => p.filename === product.photoFilename)
    setSelectedSlideIndex(index !== -1 ? index : 0)
    setShowCarousel(true)
  }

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
          {products.map((product) => (
            <motion.button
              key={product.id}
              type="button"
              onClick={() =>
                product.photoFilename ? openCarousel(product) : setSelectedProduct(product)
              }
              className="group relative overflow-hidden rounded-[20px] border bg-card text-left"
              variants={{
                hidden: { opacity: 0, scale: 0.95, filter: 'blur(6px)' },
                visible: { opacity: 1, scale: 1, filter: 'blur(0px)' },
              }}
            >
              {product.photoFilename ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/photos/${product.photoFilename}`}
                    alt="Foto produk"
                    loading="lazy"
                    decoding="async"
                    className="aspect-[4/5] w-full object-cover"
                  />
                  {/* Overlay gradient for better text readability */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-4 pb-4">
                    <div className="flex items-end justify-between gap-2">
                      <span className="text-white drop-shadow-md truncate max-w-[70%]" title={product.name}>
                        {product.name}
                      </span>
                      {product.brand && (
                        <span className="text-white/90 drop-shadow-md whitespace-nowrap">
                          {product.brand}
                        </span>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                // Fallback card without image — opens the read-only drawer directly
                <div className="flex aspect-[4/5] flex-col items-center justify-center gap-1 bg-muted/50 p-4 text-center">
                  <div className="text-3xl font-bold text-muted-foreground">
                    {product.brand?.charAt(0).toUpperCase()}
                  </div>
                  <span className="line-clamp-2 text-sm font-medium" title={product.name}>
                    {product.name}
                  </span>
                  {product.brand && <span className="text-xs text-muted-foreground">{product.brand}</span>}
                </div>
              )}
            </motion.button>
          ))}
        </div>
      </InView>

      {/* Same carousel modal as the Content page, but Edit opens the registry
          drawer (Shopee/TikTok links) — not the photo drawer with a comment */}
      {showCarousel && (
        <ProductCarouselModal
          products={carouselItems}
          initialIndex={selectedSlideIndex}
          onClose={() => setShowCarousel(false)}
          renderDrawer={(product, open, onDrawerClose) => (
            <ProductRegistryDrawer
              product={{
                id: product.id,
                productName: product.productName,
                brand: product.brand,
                picName: product.picName,
                affiliateLink: product.shopeeLink || product.affiliateLink,
                shopeeLink: product.shopeeLink,
                tiktokLink: product.tiktokLink,
                uploadedAt: product.uploadedAt,
              }}
              open={open}
              onClose={onDrawerClose}
              brandOptions={Array.from(new Set(products.map((p) => p.brand).filter(Boolean))).sort()}
              picOptions={Array.from(new Set(products.map((p) => p.picName ?? '').filter(Boolean))).sort()}
            />
          )}
        />
      )}

      {/* Read-only detail drawer for products without a photo */}
      {selectedProduct && !selectedProduct.photoFilename && (
        <ProductRegistryDrawer
          product={{
            id: selectedProduct.id,
            productName: selectedProduct.name,
            brand: selectedProduct.brand,
            picName: selectedProduct.picName ?? '',
            affiliateLink: selectedProduct.shopeeLink,
            shopeeLink: selectedProduct.shopeeLink,
            tiktokLink: selectedProduct.tiktokLink ?? null,
            uploadedAt: selectedProduct.createdAt,
          }}
          open
          onClose={() => setSelectedProduct(null)}
          brandOptions={Array.from(new Set(products.map((p) => p.brand).filter(Boolean))).sort()}
          picOptions={Array.from(new Set(products.map((p) => p.picName ?? '').filter(Boolean))).sort()}
        />
      )}
    </>
  )
}
