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
  /** Extra photo slots of this product (gallery photos linked via productId). */
  variantFilenames?: string[]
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
  // Which slot of the current product's photo strip is shown. Resets to the
  // main photo whenever the product slide changes.
  const [variantIndex, setVariantIndex] = useState(0)
  // Pure-iOS Liquid Glass styling (agreed 2026-08-23): every control follows
  // the THEME, not the photo content — light theme → milky glass, dark theme
  // → charcoal glass. No luminance sampling; readability comes from blur +
  // saturate + hairline + shadow, as on iOS.
  const { resolvedTheme } = useTheme()
  const isDarkTheme = resolvedTheme === 'dark'

  // Track current slide
  useEffect(() => {
    if (!api) return
    const onSelect = () => {
      setCurrentSlide(api.selectedScrollSnap())
      setVariantIndex(0)
    }
    api.on('select', onSelect)
    return () => {
      api.off('select', onSelect)
    }
  }, [api])

  // Reopen on a different photo: remount via key handles the fresh index,
  // but keep the tracked slide in sync if initialIndex ever changes in place.
  useEffect(() => {
    setCurrentSlide(initialIndex)
    setVariantIndex(0)
    if (api) api.scrollTo(initialIndex, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialIndex])

  // Slots of the product currently on screen: main photo first, then the
  // linked gallery photos. Strip + keyboard nav only appear when there is
  // more than one slot.
  const variants = products[currentSlide]?.variantFilenames ?? []
  const slots = [products[currentSlide]?.filename, ...variants].filter(
    (f): f is string => Boolean(f),
  )
  const hasVariants = slots.length > 1

  // ↑/↓ cycles through the current product's photo slots (wraps around);
  // ←/→ (embla's own arrows) keep switching PRODUCTS as before.
  useEffect(() => {
    if (!hasVariants) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      setVariantIndex((prev) =>
        event.key === 'ArrowUp'
          ? (prev - 1 + slots.length) % slots.length
          : (prev + 1) % slots.length,
      )
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [hasVariants, slots.length])

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* Width mirrors the 9:16 card (CAROUSEL_DRAWER_WIDTH); on sm+ it grows
          by 2×48px gutters (sm:px-12) so the native -left/right-12 arrows sit
          OUTSIDE the card but still INSIDE the dialog box — anything landing
          on the overlay counts as outside-click and closes the modal. The
          built-in overlay dim + blur are neutralized so the letterbox area
          stays truly transparent. */}
      {/* With variant slots the dialog widens to fit [strip | card] side by
          side (the ←/→ arrows live in the 6rem gap between them); without
          them the original card-plus-gutters formula applies unchanged.
          Variant mode uses w-max (not w-auto): the fixed-positioned dialog's
          shrink-to-fit caps available space at viewport−left = 50% of the
          screen, which silently squeezed the whole composition. */}
      <DialogContent
        className={`gap-0 ${
          hasVariants
            ? 'w-[calc(100%-2rem)] sm:w-max'
            : `${CAROUSEL_DRAWER_WIDTH} sm:w-[min(calc((100dvh-120px)*9/16+6rem),calc(100%-2rem))] sm:px-12`
        } max-w-none sm:max-w-none border-0 bg-transparent p-0 ring-0 shadow-none [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent [&>[data-slot=dialog-overlay]]:backdrop-blur-none`}
      >
        <DialogTitle className="sr-only">
          Foto produk: {products[currentSlide]?.productName ?? ''}
        </DialogTitle>
        {/* Variant mode lays out [strip | carousel] in one row, both centered
            against each other; plain mode is the carousel alone. The gap widens
            to 6rem so the ← arrow (which hangs 54–82px off the card's left
            edge) floats in open space instead of covering the thumbnails. */}
        <div className={`flex items-center ${hasVariants ? 'gap-24' : ''}`}>
        {/* Variant slots: a grid of large thumbnails (2 per row) sitting LEFT
            of the 9:16 card, its height capped at the card's so both edges
            stay aligned (items-center above). Click a slot to swap the card's
            photo without leaving this product (←/→ still switch products —
            ← lives in the widened gap, → floats right of the card). */}
        {hasVariants && (
          <div className="grid max-h-[min(calc(100dvh-120px),853px)] shrink-0 grid-cols-2 content-start gap-2 overflow-y-auto">
            {slots.map((filename, index) => (
              <button
                key={filename}
                type="button"
                aria-label={`Foto varian ${index + 1} dari ${slots.length}`}
                aria-current={index === variantIndex}
                onClick={() => setVariantIndex(index)}
                className={`aspect-[9/16] w-36 overflow-hidden rounded-xl border shadow-md transition-all ${
                  index === variantIndex
                    ? isDarkTheme
                      ? 'border-white/70 ring-2 ring-white/50'
                      : 'border-black/60 ring-2 ring-black/40'
                    : `${isDarkTheme ? 'border-white/25' : 'border-black/20'} opacity-60 hover:opacity-100`
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/photos/${filename}`} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}
        {/* Variant mode needs a DEFINITE carousel width: the dialog is
            shrink-to-fit (sm:w-auto) while this carousel would be w-full — a
            circular sizing loop that collapses both to min-content and
            squeezes the 9:16 card to ~207px. Pinning the viewport to the
            card's own width formula (the same one as its height budget)
            breaks the loop; slides are basis-full of it, so the card renders
            at its true 9:16 width. Plain mode keeps w-full inside the
            dialog's explicit px-12 gutters. */}
        <Carousel
          setApi={setApi}
          // startIndex makes embla land on the clicked photo natively;
          // seeding currentSlide alone never scrolls the track (snap 0 wins).
          opts={{ align: 'center', loop: false, startIndex: initialIndex }}
          // min-w-0 lets the carousel shrink inside the dialog's grid —
          // without it the embla track's min-content (all slides) forces
          // the region wider than the dialog and the card drifts off-center.
          className={hasVariants ? 'w-[min(calc((100dvh-120px)*9/16),480px)]' : 'w-full min-w-0'}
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
                    src={`/photos/${slots[variantIndex] ?? product.filename}`}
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
                        ? 'border-black/10 bg-black/25 text-white hover:bg-black/35 hover:text-white!'
                        : 'border-white/60 bg-white/45 text-black hover:bg-white/55 hover:text-black!'
                    }`}
                    onClick={onClose}
                  >
                    <X />
                  </Button>

                  {/* Bottom group (see overlay spec above): name + brand take
                      over the old PIC slot at bottom-left; Edit stays
                      right, baseline-aligned with brand so every bottom edge
                      sits at the same 24px inset. Same iOS glass pair as X,
                      with Edit's agreed stadium metrics (py-2/px-4, 14px). */}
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
                      className={`h-auto rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 px-4 py-2 text-sm font-medium shrink-0 opacity-0 group-hover:opacity-100 transition-colors max-sm:opacity-100 ${
                        isDarkTheme
                          ? 'border-black/10 bg-black/25 text-white hover:bg-black/35 hover:text-white!'
                          : 'border-white/60 bg-white/45 text-black hover:bg-white/55 hover:text-black!'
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

          {/* Native shadcn arrows. Plain mode: outside the card in the dialog's
              px-12 gutters (unchanged). Variant mode: inside the gap between
              strip and card, so they stay visible without covering either. */}
          <CarouselPrevious
            variant="default"
            size="icon"
            className={`absolute inset-y-0 z-10 hidden sm:flex rounded-full shadow-lg ${
              hasVariants ? '-left-[4.25rem]' : '-left-12 bg-white/95 text-black hover:bg-white'
            }`}
          />
          <CarouselNext
            variant="default"
            size="icon"
            className={`absolute inset-y-0 z-10 hidden sm:flex rounded-full shadow-lg ${
              hasVariants ? '-right-[4.25rem] bg-white/95 text-black hover:bg-white' : '-right-12 bg-white/95 text-black hover:bg-white'
            }`}
          />
        </Carousel>
        </div>

        {/* Pagination indicator (outside the photo). pt-3 sets the card→pill
            gap at exactly 12px — leading-none + inline-block keep the line box
            from adding phantom height. Same iOS glass pair as the buttons,
            theme-driven: light → milky, dark → charcoal. */}
        <div className="pt-3 pb-2 text-center leading-none">
          <span
            className={`inline-block px-3 py-1.5 text-xs font-semibold rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 transition-colors ${
              isDarkTheme
                ? 'border-black/10 bg-black/25 text-white'
                : 'border-white/60 bg-white/45 text-black'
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
