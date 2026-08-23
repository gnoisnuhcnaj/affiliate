'use client'

import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { useRouter } from 'next/navigation'
import { InView } from '@/components/core/in-view'
import { ProductCarouselModal, type ProductForCarousel } from './product-carousel-modal'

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

export function GalleryGrid({ initialPhotos }: { initialPhotos: GalleryPhoto[] }) {
  const router = useRouter()
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0)
  const [showCarousel, setShowCarousel] = useState(false)

  // Filtering and registry-name resolution (ADR-0001) live in the parent
  // (ContentViewSwitcher); this grid renders the slice it receives.
  const carouselItems = useMemo<ProductForCarousel[]>(() => initialPhotos, [initialPhotos])

  // The carousel shows exactly this list, so the clicked card's index in it
  // is the right starting slide.
  const openCarousel = (photo: GalleryPhoto) => {
    const index = carouselItems.findIndex((p) => p.filename === photo.filename)
    setShowCarousel(true)
    setSelectedSlideIndex(index !== -1 ? index : 0)
  }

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
            {initialPhotos.map((photo) => (
              <motion.button
                key={photo.id}
                type="button"
                onClick={() => openCarousel(photo)}
                className="group relative overflow-hidden rounded-[20px] border bg-card text-left"
                variants={{
                  hidden: { opacity: 0, scale: 0.95, filter: 'blur(6px)' },
                  visible: { opacity: 1, scale: 1, filter: 'blur(0px)' },
                }}
              >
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
              </motion.button>
            ))}
          </div>
        </InView>
      )}

      {/* Product Carousel Modal */}
      {showCarousel && (
        <ProductCarouselModal
          products={carouselItems}
          initialIndex={selectedSlideIndex}
          onClose={() => setShowCarousel(false)}
          onPhotoDeleted={() => router.refresh()}
        />
      )}
    </>
  )
}
