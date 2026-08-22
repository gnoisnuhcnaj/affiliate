'use client'

import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from '@/components/ui/carousel'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { CAROUSEL_DRAWER_WIDTH, ProductDetailDrawer } from './product-detail-drawer'
import type { GalleryPhoto } from './gallery-grid'

export interface ProductForCarousel extends GalleryPhoto {
  productName: string
  brand: string
  picName: string
}

/**
 * Overlay text spec for the 9:16 carousel card (agreed 2026-08-22):
 *
 * - Text anchors to the CARD edges (not the painted photo) — stable across
 *   slides regardless of each photo's letterboxing.
 * - Two flex groups with a uniform 16px inset (p-4):
 *   • Top group: brand badge (left) + close button (right), items-start.
 *   • Bottom group: PIC label (left) + Edit button (right), items-center —
 *     one flex row guarantees vertical alignment instead of two
 *     independently-positioned absolutes.
 * - Type scale (kept): brand badge text-xs 12px, product name text-base
 *   bold 16px, PIC text-sm 14px.
 */
interface ProductCarouselModalProps {
  products: ProductForCarousel[]
  initialIndex: number
  onClose: () => void
  onPhotoDeleted?: (photo: GalleryPhoto) => void
}

export function ProductCarouselModal({
  products,
  initialIndex,
  onClose,
  onPhotoDeleted,
}: ProductCarouselModalProps) {
  const [api, setApi] = useState<CarouselApi | null>(null)
  const [currentSlide, setCurrentSlide] = useState(initialIndex)
  const [drawerOpen, setDrawerOpen] = useState(false)

  // Track current slide
  useEffect(() => {
    if (!api) return
    const onSelect = () => setCurrentSlide(api.selectedScrollSnap())
    api.on('select', onSelect)
    return () => {
      api.off('select', onSelect)
    }
  }, [api])

  // Reopen on a different photo: remount via key handles the fresh index,
  // but keep the tracked slide in sync if initialIndex ever changes in place.
  useEffect(() => {
    setCurrentSlide(initialIndex)
    if (api) api.scrollTo(initialIndex, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialIndex])

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* Width mirrors the 9:16 card (CAROUSEL_DRAWER_WIDTH); on sm+ it grows
          by 2×48px gutters (sm:px-12) so the native -left/right-12 arrows sit
          OUTSIDE the card but still INSIDE the dialog box — anything landing
          on the overlay counts as outside-click and closes the modal. The
          built-in overlay dim + blur are neutralized so the letterbox area
          stays truly transparent. */}
      <DialogContent
        className={`${CAROUSEL_DRAWER_WIDTH} max-w-none sm:max-w-none sm:w-[min(calc((100dvh-120px)*9/16+6rem),calc(100%-2rem))] border-0 bg-transparent p-0 ring-0 sm:px-12 shadow-none [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent [&>[data-slot=dialog-overlay]]:backdrop-blur-none`}
      >
        <DialogTitle className="sr-only">
          Foto produk: {products[currentSlide]?.productName ?? ''}
        </DialogTitle>
        <Carousel
          setApi={setApi}
          // startIndex makes embla land on the clicked photo natively;
          // seeding currentSlide alone never scrolls the track (snap 0 wins).
          opts={{ align: 'center', loop: false, startIndex: initialIndex }}
          // min-w-0 lets the carousel shrink inside the dialog's grid —
          // without it the embla track's min-content (all slides) forces
          // the region wider than the dialog and the card drifts off-center.
          className="w-full min-w-0"
        >
          <CarouselContent>
            {products.map((product) => (
              <CarouselItem key={product.id} className="basis-full">
                {/* Card container */}
                {/* 9:16 card, sized by viewport height so it never overflows the screen.
                    Letterbox backdrop flips per theme: black gap on light, white on dark
                    (the contained img leaves these bands transparent). */}
                <div className="relative mx-auto aspect-[9/16] h-[min(calc(100dvh-120px),853px)] max-w-full overflow-hidden rounded-xl bg-black group dark:bg-white">
                  {/*
                    Photo contained WHOLE inside the 9:16 frame — never
                    cropped or zoomed. Photos whose ratio differs from 9:16
                    leave transparent letterbox bands inside the frame.
                  */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/photos/${product.filename}`}
                    alt={product.productName}
                    className="h-full w-full object-contain"
                  />

                  {/* Bottom gradient only — keeps the letterbox area clear */}
                  <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/70 to-transparent" />

                  {/* Top group (see overlay spec above): brand + close on one
                      16px-inset row; name flows under it, no hardcoded offset. */}
                  <div className="absolute inset-x-0 top-0 p-4 z-10">
                    <div className="flex items-start justify-between gap-2">
                      <Badge variant="secondary" className="text-xs">
                        {product.brand}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="-mt-1 -mr-1 h-8 w-8 shrink-0 rounded-full bg-black/50 text-white hover:bg-black/70 opacity-0 group-hover:opacity-100 transition-opacity"
                        onClick={onClose}
                      >
                        <X />
                      </Button>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-white drop-shadow-md line-clamp-2 leading-tight">
                      {product.productName}
                    </h3>
                  </div>

                  {/* Bottom group: PIC + Edit share one aligned row */}
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 p-4 z-20">
                    <p className="text-sm font-medium text-white/90 drop-shadow-md">
                      PIC: {product.picName || '—'}
                    </p>
                    <Button
                      variant="default"
                      size="sm"
                      className="h-8 px-3 shadow-lg text-xs opacity-0 group-hover:opacity-100 transition-opacity max-sm:opacity-100"
                      onClick={() => setDrawerOpen(true)}
                    >
                      Edit
                    </Button>
                  </div>
                </div>
              </CarouselItem>
            ))}
          </CarouselContent>

          {/* Native shadcn arrows: -left/right-12 puts them outside the card,
              inside the dialog's sm:px-12 gutter (see DialogContent above). */}
          <CarouselPrevious
            variant="default"
            size="icon"
            className="absolute inset-y-0 -left-12 z-10 hidden sm:flex bg-white/95 text-black hover:bg-white rounded-full shadow-lg"
          />
          <CarouselNext
            variant="default"
            size="icon"
            className="absolute inset-y-0 -right-12 z-10 hidden sm:flex bg-white/95 text-black hover:bg-white rounded-full shadow-lg"
          />
        </Carousel>

        {/* Pagination indicator (outside the photo; -mt-2 cancels the dialog's grid gap) */}
        <div className="-mt-2 pb-2 text-center">
          <span className="px-3 py-1.5 text-xs font-semibold text-white bg-black/60 backdrop-blur-sm rounded-full shadow-lg">
            {currentSlide + 1} dari {products.length}
          </span>
        </div>

        {/* Detail drawer for the photo on the current slide */}
        {products[currentSlide] && (
          <ProductDetailDrawer
            product={products[currentSlide]}
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            onDeleted={(deleted) => {
              // The deleted photo's slide is gone once the parent refreshes —
              // close the whole modal rather than showing a stale slide.
              setDrawerOpen(false)
              onClose()
              onPhotoDeleted?.(deleted)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
