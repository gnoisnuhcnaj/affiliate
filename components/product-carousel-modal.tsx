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
import { ProductDetailDrawer } from './product-detail-drawer'
import type { GalleryPhoto } from './gallery-grid'

export interface ProductForCarousel extends GalleryPhoto {
  productName: string
  brand: string
  picName: string
}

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

  // Scroll to initial index once the carousel is ready
  useEffect(() => {
    if (api && currentSlide !== initialIndex) {
      api.scrollTo(initialIndex, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api])

  // Keep the tracked slide in sync when reopening on a different photo
  useEffect(() => {
    setCurrentSlide(initialIndex)
    if (api) api.scrollTo(initialIndex, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialIndex])

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* fit-content so the transparent dialog hugs the 9:16 card — no dead
          bands left/right of the photo */}
      <DialogContent className="w-fit max-w-[calc(100%-2rem)] border-0 bg-transparent p-0 shadow-none [&>button]:hidden">
        <DialogTitle className="sr-only">
          Foto produk: {products[currentSlide]?.productName ?? ''}
        </DialogTitle>
        <Carousel
          setApi={setApi}
          opts={{ align: 'center', loop: false }}
          className="w-full"
        >
          <CarouselContent>
            {products.map((product) => (
              <CarouselItem key={product.id} className="basis-full">
                {/* Card container */}
                {/* 9:16 card, sized by viewport height so it never overflows the screen */}
                <div className="relative mx-auto aspect-[9/16] h-[min(calc(100dvh-120px),853px)] max-w-full overflow-hidden rounded-xl group">
                  {/*
                    Photo keeps its natural aspect ratio, centered in the 9:16
                    frame: 9:16 photos fill it edge-to-edge, wider ones show
                    letterboxed with the blurred photo as backdrop (no dead
                    gray space).
                  */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/photos/${product.filename}`}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 h-full w-full scale-110 object-cover blur-2xl"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/photos/${product.filename}`}
                    alt={product.productName}
                    className="absolute inset-0 m-auto max-h-full max-w-full object-contain"
                  />

                  {/* Gradient overlay for better text readability */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

                  {/* Close button - positioned at top-right of CARD */}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="absolute top-2 right-2 h-8 w-8 rounded-full bg-black/50 text-white hover:bg-black/70 z-20 opacity-0 group-hover:opacity-100 transition-opacity"
                    onClick={onClose}
                  >
                    <X />
                  </Button>

                  {/* Brand badge - top-left ON PHOTO */}
                  <Badge variant="secondary" className="absolute top-3 left-3 text-xs z-10">
                    {product.brand}
                  </Badge>

                  {/* Product name - below brand ON PHOTO */}
                  <h3 className="absolute top-10 left-3 right-3 text-base font-bold text-white drop-shadow-md line-clamp-2 leading-tight z-10">
                    {product.productName}
                  </h3>

                  {/* PIC name - bottom-left ON PHOTO */}
                  <p className="absolute bottom-6 left-3 text-sm font-medium text-white/90 drop-shadow-md z-10">
                    PIC: {product.picName || '—'}
                  </p>

                  {/* Edit shortcut - opens the detail drawer */}
                  <Button
                    variant="default"
                    size="sm"
                    className="absolute bottom-5 right-3 h-8 px-3 shadow-lg text-xs z-20 opacity-0 group-hover:opacity-100 transition-opacity max-sm:opacity-100"
                    onClick={() => setDrawerOpen(true)}
                  >
                    Edit
                  </Button>
                </div>
              </CarouselItem>
            ))}
          </CarouselContent>

          {/* Navigation arrows */}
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
