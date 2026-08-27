'use client'

import { useEffect, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Images } from 'lucide-react'
import { InView } from '@/components/core/in-view'
import type { ProductForCarousel } from './product-carousel-modal'
import { ProductCarouselMorph } from './product-carousel-morph'
import { JENIS_LABELS, libraryItemLabel } from '@/lib/photos'
import type { LibraryProductRef } from '@/lib/api-library'

export interface GalleryPhoto {
  id: string
  filename: string
  jenis: string
  judul: string | null
  /** ID Content "NNN-S/C/R" — absent on legacy snapshot callers. */
  contentCode?: string | null
  videoFilename?: string | null
  /** Carousel slides in playback order (cover excluded). */
  slideFilenames?: string[]
  /** Featured products in order (ADR-0008) — [0] is the PRIMARY ({link}). */
  products: LibraryProductRef[]
  picName: string
  comment: string | null
  uploadedAt: string
}

// Entrance stagger for the grid, applied to each morph trigger via variant
// propagation from the InView parent.
const CARD_VARIANTS = {
  hidden: { opacity: 0, scale: 0.95, filter: 'blur(6px)' },
  visible: { opacity: 1, scale: 1, filter: 'blur(0px)' },
}

/**
 * Bottom overlay shared by every card variant, two columns of two lines:
 * left = primary product name over its brand, right = ID Content over jenis.
 */
function CardOverlay({ photo }: { photo: GalleryPhoto }) {
  const primary = photo.products[0]
  return (
    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-4 pb-4">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          {primary ? (
            <>
              <span className="block truncate text-sm font-medium text-white drop-shadow-md" title={primary.productName}>
                {primary.productName}
              </span>
              <span className="block truncate text-xs text-white/75 drop-shadow-md" title={primary.brand}>
                {primary.brand || '—'}
              </span>
            </>
          ) : (
            // Legacy item without featured products falls back to its display label.
            <span className="block truncate text-sm font-medium text-white drop-shadow-md" title={libraryItemLabel(photo)}>
              {libraryItemLabel(photo)}
            </span>
          )}
        </div>
        <div className="shrink-0 text-right">
          <span className="block font-mono text-xs font-medium text-white drop-shadow-md">
            {photo.contentCode ?? '—'}
          </span>
          <span className="block text-xs text-white/75 drop-shadow-md">{JENIS_LABELS[photo.jenis] ?? photo.jenis}</span>
        </div>
      </div>
    </div>
  )
}

export function GalleryGrid({
  initialPhotos,
  autoOpenItemId,
}: {
  initialPhotos: GalleryPhoto[]
  /** Deep-linked item whose preview opens on load (?item=…); ignored if absent. */
  autoOpenItemId?: string | null
}) {
  const router = useRouter()

  // Image-backed items go through the morph carousel; reels render as their
  // own inline player cards (the morph dialog is image-only).
  const imageItems = useMemo(() => initialPhotos.filter((p) => p.jenis !== 'reel'), [initialPhotos])
  const reels = useMemo(() => initialPhotos.filter((p) => p.jenis === 'reel'), [initialPhotos])
  const carouselItems = useMemo<ProductForCarousel[]>(
    () =>
      imageItems.map((p) => ({
        ...p,
        // The modal displays the PRIMARY product's identity.
        productName: p.products[0]?.productName ?? '',
        brand: p.products[0]?.brand ?? '',
        extraFilenames: p.slideFilenames ?? [],
      })),
    [imageItems],
  )

  // Reels have no modal (inline players), so their deep link scrolls the
  // card into view instead — the media is already "previewed" in place.
  const reelRef = useRef<HTMLDivElement | null>(null)
  const deepLinkedReel = autoOpenItemId !== undefined && autoOpenItemId !== null && reels.some((r) => r.id === autoOpenItemId)
  useEffect(() => {
    if (deepLinkedReel) reelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [deepLinkedReel])

  if (initialPhotos.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Tidak ada konten yang cocok dengan filter.</p>
  }

  return (
    <InView
      viewOptions={{ once: true, margin: '0px 0px -80px 0px' }}
      variants={{
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
      }}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {/* Each image card IS its morph dialog: clicking a thumbnail expands it
            into the carousel starting at that item (its index in the list =
            the old openCarousel findIndex result). */}
        {imageItems.map((photo, index) => (
          <ProductCarouselMorph
            key={photo.id}
            products={carouselItems}
            initialIndex={index}
            autoOpen={photo.id === autoOpenItemId}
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
                {photo.jenis === 'carousel' && (photo.slideFilenames?.length ?? 0) > 0 && (
                  <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
                    <Images className="h-3 w-3" aria-hidden />
                    {1 + (photo.slideFilenames?.length ?? 0)}
                  </span>
                )}
                <CardOverlay photo={photo} />
              </>
            }
          />
        ))}

        {/* Reels: plain playback cards — no modal, video controls directly. */}
        {reels.map((photo) => (
          <div
            key={photo.id}
            ref={photo.id === autoOpenItemId ? reelRef : undefined}
            className="group relative overflow-hidden rounded-[20px] border bg-card text-left"
          >
            <video
              src={`/videos/${photo.videoFilename ?? ''}`}
              controls
              preload="metadata"
              className="aspect-[4/5] w-full bg-black object-cover"
            />
            <CardOverlay photo={photo} />
          </div>
        ))}
      </div>
    </InView>
  )
}
