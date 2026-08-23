'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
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
  // iOS-style adaptive glass: sample the photo's luminance under the close
  // button's corner and flip the material — bright backdrop gets a charcoal
  // glass, dark backdrop gets a milky glass. Edit stays static charcoal
  // (always over the dark bottom gradient); the pill is theme-aware.
  const { resolvedTheme } = useTheme()
  const [closeOnBright, setCloseOnBright] = useState(true)
  const imgRef = useRef<HTMLImageElement>(null)

  const sampleCornerLuminance = useCallback((img: HTMLImageElement) => {
    // Letterbox bands are transparent in the <img>, so seed the canvas with
    // the card's own backdrop color (black on light theme, white on dark)
    // before drawing — the sampled area then matches what the user sees.
    const isDark = document.documentElement.classList.contains('dark')
    const canvas = document.createElement('canvas')
    const W = 64
    const H = 64
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    ctx.fillStyle = isDark ? '#ffffff' : '#000000'
    ctx.fillRect(0, 0, W, H)
    // Draw only the top-right quadrant (the close button's zone), scaled to fit.
    ctx.drawImage(img, img.naturalWidth / 2, 0, img.naturalWidth / 2, img.naturalHeight / 2, 0, 0, W, H)
    const { data } = ctx.getImageData(0, 0, W, H)
    let sum = 0
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    }
    // Threshold sits mid-gap between the observed dark/bright photo clusters
    // (corner luminance ≤114 vs ≥139) so borderline photos never flicker.
    setCloseOnBright(sum / (data.length / 4) > 126)
  }, [])

  useEffect(() => {
    const img = imgRef.current
    if (!img) return
    let cancelled = false
    const run = () => {
      if (!cancelled) sampleCornerLuminance(img)
    }
    if (img.complete && img.naturalWidth > 0) {
      // Already decoded (cache) — wait one frame so the committed DOM settles.
      const raf = requestAnimationFrame(run)
      return () => {
        cancelled = true
        cancelAnimationFrame(raf)
      }
    }
    // decode() resolves whenever pixels are ready — no missed-event race.
    img.decode().then(run).catch(() => {
      img.addEventListener('load', run, { once: true })
    })
    return () => {
      cancelled = true
      img.removeEventListener('load', run)
    }
  }, [currentSlide, sampleCornerLuminance])

  // Re-sample when the theme flips: the letterbox color changes too.
  useEffect(() => {
    const img = imgRef.current
    if (img?.complete && img.naturalWidth > 0) sampleCornerLuminance(img)
  }, [resolvedTheme, sampleCornerLuminance])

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
            {products.map((product, index) => (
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
                    Only the ACTIVE slide's img gets the luminance-sampling ref.
                  */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    ref={index === currentSlide ? imgRef : undefined}
                    src={`/photos/${product.filename}`}
                    alt={product.productName}
                    className="h-full w-full object-contain"
                  />

                  {/* Bottom gradient only — keeps the letterbox area clear */}
                  <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/70 to-transparent" />

                  {/* Close button stays pinned to the card's top-right corner
                      (24px inset), independent of the text block. iOS-style
                      ADAPTIVE glass: bright backdrop → charcoal glass with a
                      white icon; dark backdrop → milky glass with a black one. */}
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className={`absolute top-6 right-6 z-20 rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 opacity-0 group-hover:opacity-100 transition-colors ${
                      closeOnBright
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
                      sits at the same 24px inset. Edit is an OPAQUE warm-gray
                      stadium pill (spec agreed 2026-08-23) — not glass.
                      Display/nowrap come from the Button base; h-auto +
                      paddings neutralize the built-in size metrics. */}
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
                      // Warm-gray GLASS per user correction ("tetap mau glass"):
                      // translucent fill of #6b6459 + blur/saturate, same
                      // stadium/padding/type metrics as the agreed spec.
                      className="h-auto rounded-full border border-white/20 bg-[#6b6459]/65 px-4 py-2.5 text-sm font-medium text-[#f5f5f0] shadow-lg backdrop-blur-md backdrop-saturate-150 hover:bg-[#7a7264]/80 hover:text-[#f5f5f0]! shrink-0 opacity-0 group-hover:opacity-100 transition-opacity max-sm:opacity-100"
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
            from adding phantom height. Same glass pair as the overlay buttons,
            mapped by theme: its backdrop (page background) is uniform per
            theme, so light → charcoal, dark → milky — no sampling needed. */}
        <div className="pt-3 pb-2 text-center leading-none">
          <span
            className={`inline-block px-3 py-1.5 text-xs font-semibold rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 transition-colors ${
              resolvedTheme === 'dark'
                ? 'border-white/60 bg-white/70 text-black'
                : 'border-black/10 bg-black/40 text-white'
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
