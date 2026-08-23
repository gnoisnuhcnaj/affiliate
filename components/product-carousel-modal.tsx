'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTheme } from 'next-themes'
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
 * - Two flex groups with a uniform 24px inset (p-6):
 *   • Bottom-left group: product name, brand flows under it — occupying
 *     the old PIC slot.
 *   • Top-right: close button (also 24px). Bottom-right: Edit button.
 * - Type scale: product name 24px bold, brand 16px regular (original
 *   casing); readability over photos comes from the drop-shadow.
 */
interface ProductCarouselModalProps {
  products: ProductForCarousel[]
  initialIndex: number
  onClose: () => void
  onPhotoDeleted?: (photo: GalleryPhoto) => void
  /**
   * Drawer the Edit button opens for the current slide. Defaults to the
   * photo drawer (Content page); Brand Product injects the registry drawer
   * so its Edit shows Shopee/TikTok links instead of a comment.
   */
  renderDrawer?: (product: ProductForCarousel, open: boolean, onClose: () => void) => ReactNode
}

export function ProductCarouselModal({
  products,
  initialIndex,
  onClose,
  onPhotoDeleted,
  renderDrawer,
}: ProductCarouselModalProps) {
  const [api, setApi] = useState<CarouselApi | null>(null)
  const [currentSlide, setCurrentSlide] = useState(initialIndex)
  const [drawerOpen, setDrawerOpen] = useState(false)
  // Pure-iOS Liquid Glass styling (agreed 2026-08-23): every control follows
  // the THEME, not the photo content — light theme → milky glass, dark theme
  // → charcoal glass. No luminance sampling; readability comes from blur +
  // saturate + hairline + shadow, as on iOS.
  const { resolvedTheme } = useTheme()
  const isDarkTheme = resolvedTheme === 'dark'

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
        className={`gap-0 ${CAROUSEL_DRAWER_WIDTH} max-w-none sm:max-w-none sm:w-[min(calc((100dvh-120px)*9/16+6rem),calc(100%-2rem))] border-0 bg-transparent p-0 ring-0 sm:px-12 shadow-none [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent [&>[data-slot=dialog-overlay]]:backdrop-blur-none`}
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
                <div className="relative mx-auto aspect-[9/16] h-[min(calc(100dvh-120px),853px)] max-w-full overflow-hidden rounded-[38px] bg-black group dark:bg-white">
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

                  {/* Close button stays pinned to the card's top-right corner
                      (24px inset), independent of the text block. Pure-iOS
                      glass pair, theme-driven (see isDarkTheme above). */}
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className={`absolute top-6 right-6 z-20 rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 opacity-0 group-hover:opacity-100 transition-colors ${
                      isDarkTheme
                        ? 'border-black/10 bg-black/40 text-white hover:bg-black/50 hover:text-white!'
                        : 'border-white/60 bg-white/70 text-black hover:bg-white/80 hover:text-black!'
                    }`}
                    onClick={onClose}
                  >
                    <X />
                  </Button>

                  {/* Bottom group (see overlay spec above): name + brand take
                      over the old PIC slot at bottom-left; Edit stays
                      right, baseline-aligned with brand so every bottom edge
                      sits at the same 24px inset. Same iOS glass pair as X,
                      with Edit's agreed stadium metrics (py-2.5/px-4, 14px). */}
                  <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-6 z-20">
                    <div>
                      <h3 className="text-2xl font-bold text-white drop-shadow-lg line-clamp-2 leading-snug">
                        {product.productName}
                      </h3>
                      <span className="mt-1 block text-base text-white drop-shadow-md">
                        {product.brand}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      className={`h-auto rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 px-4 py-2.5 text-sm font-medium shrink-0 opacity-0 group-hover:opacity-100 transition-colors max-sm:opacity-100 ${
                        isDarkTheme
                          ? 'border-black/10 bg-black/40 text-white hover:bg-black/50 hover:text-white!'
                          : 'border-white/60 bg-white/70 text-black hover:bg-white/80 hover:text-black!'
                      }`}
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

        {/* Pagination indicator (outside the photo). pt-3 sets the card→pill
            gap at exactly 12px — leading-none + inline-block keep the line box
            from adding phantom height. Same iOS glass pair as the buttons,
            theme-driven: light → milky, dark → charcoal. */}
        <div className="pt-3 pb-2 text-center leading-none">
          <span
            className={`inline-block px-3 py-1.5 text-xs font-semibold rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 transition-colors ${
              isDarkTheme
                ? 'border-black/10 bg-black/40 text-white'
                : 'border-white/60 bg-white/70 text-black'
            }`}
          >
            {currentSlide + 1} dari {products.length}
          </span>
        </div>

        {/* Detail drawer for the photo on the current slide (overridable) */}
        {products[currentSlide] &&
          (renderDrawer ? (
            renderDrawer(products[currentSlide], drawerOpen, () => setDrawerOpen(false))
          ) : (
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
          ))}
      </DialogContent>
    </Dialog>
  )
}
