'use client'

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { InView } from '@/components/core/in-view'
import type { ProductForCarousel } from './product-carousel-modal'
import { ProductCarouselMorph } from './product-carousel-morph'

export interface GalleryPhoto {
  id: string
  filename: string
  affiliateLink: string
  productName: string
  brand: string
  picName: string
  productId: string | null
  shopeeLink: string | null
  tiktokLink: string | null
  comment: string | null
  uploadedAt: string
}

// Entrance stagger for the grid, applied to each morph trigger via variant
// propagation from the InView parent.
const CARD_VARIANTS = {
  hidden: { opacity: 0, scale: 0.95, filter: 'blur(6px)' },
  visible: { opacity: 1, scale: 1, filter: 'blur(0px)' },
}

export function GalleryGrid({ initialPhotos }: { initialPhotos: GalleryPhoto[] }) {
  const router = useRouter()

  // Filtering and registry-name resolution (ADR-0001) live in the parent
  // (ContentViewSwitcher); this grid renders the slice it receives.
  const carouselItems = useMemo<ProductForCarousel[]>(() => initialPhotos, [initialPhotos])

  return (
    <>
      {initialPhotos.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Tidak ada konten yang cocok dengan filter.</p>
      ) : (
        <InView
          viewOptions={{ once: true, margin: '0px 0px -80px 0px' }}
          variants={{
            hidden: { opacity: 0 },
            visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
          }}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {/* Each card IS its morph dialog: clicking a thumbnail expands it
                into the carousel starting at that photo (its index in the
                list = the old openCarousel findIndex result). */}
            {initialPhotos.map((photo, index) => (
              <ProductCarouselMorph
                key={photo.id}
                products={carouselItems}
                initialIndex={index}
                onPhotoDeleted={() => router.refresh()}
                cardVariants={CARD_VARIANTS}
                cardClassName="group relative overflow-hidden rounded-[20px] border bg-card text-left"
                card={
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/photos/${photo.filename}`}
                      alt="Foto produk"
                      loading="lazy"
                      decoding="async"
                      className="aspect-[4/5] w-full object-cover"
                    />
                    {/* Overlay gradient for better text readability */}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-4 pb-4">
                      <div className="flex items-end justify-between gap-2">
                        <span className="text-white drop-shadow-md truncate max-w-[70%]" title={photo.productName}>
                          {photo.productName}
                        </span>
                        {photo.brand && (
                          <span className="text-white/90 drop-shadow-md whitespace-nowrap">
                            {photo.brand}
                          </span>
                        )}
                      </div>
                    </div>
                  </>
                }
              />
            ))}
          </div>
        </InView>
      )}
    </>
  )
}
