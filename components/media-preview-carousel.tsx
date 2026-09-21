'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from '@/components/ui/carousel'
import { mediaProxyUrl } from '@/lib/photos'
import { cn } from '@/lib/utils'

/**
 * The chosen Content's media: one tall slide, thumbnails underneath.
 *
 * Built on the ReUI/shadcn carousel example `c-carousel-9`, adapted rather than
 * restyled: the thumbnail strip stays BELOW the main slide (the brief), and the
 * main slide is 9:16 because that is the shape these covers are actually posted
 * in — a wider crop would misrepresent what goes out.
 *
 * A single item renders as one slide with no strip: an embla carousel with one
 * snap point is only a drag target that goes nowhere.
 *
 * `overlay` is drawn INSIDE the 9:16 stage, over the media — the same placement
 * `/content` uses for a Content's code (`gallery-grid.tsx`, CardOverlay). It is
 * a slot rather than fixed markup because what identifies a Content is the
 * caller's business: Auto Schedule puts the code and PIC there, and a different
 * caller may want neither.
 */
export function MediaPreviewCarousel({
  filenames,
  overlay,
}: {
  filenames: string[]
  /** Rendered over the bottom of every slide. */
  overlay?: ReactNode
}) {
  const [mainApi, setMainApi] = useState<CarouselApi>()
  const [thumbApi, setThumbApi] = useState<CarouselApi>()
  const [selectedIndex, setSelectedIndex] = useState(0)

  const onThumbClick = useCallback(
    (index: number) => {
      mainApi?.scrollTo(index)
    },
    [mainApi],
  )

  const onSelect = useCallback(() => {
    if (!mainApi) return
    const index = mainApi.selectedScrollSnap()
    setSelectedIndex(index)
    thumbApi?.scrollTo(index)
  }, [mainApi, thumbApi])

  useEffect(() => {
    if (!mainApi) return
    onSelect()
    mainApi.on('select', onSelect)
    mainApi.on('reInit', onSelect)
    return () => {
      mainApi.off('select', onSelect)
      mainApi.off('reInit', onSelect)
    }
  }, [mainApi, onSelect])

  if (filenames.length === 0) return null

  return (
    <div className="flex w-full flex-col gap-2">
      {/* The viewport is capped, not just the frame inside it. `CarouselItem` is
          `basis-full`, so an unconstrained Carousel makes every slide as wide as
          the whole panel — the stage then travels that full distance on each
          change, which reads as a long swipe across the column. Capping the
          Carousel itself makes one slide = one stage, so the move is only as
          wide as the stage. No `mx-auto`: it stays left-aligned, leaving room
          for the caption and comment beside it. */}
      <Carousel setApi={setMainApi} className="w-full max-w-[340px]">
        <CarouselContent>
          {filenames.map((filename, index) => (
            <CarouselItem key={`${filename}-${index}`}>
              {/* 9:16 with a BLACK stage and `object-contain` inside, matching the
                  /content carousel: a 4:5 photo keeps its own shape and is
                  letterboxed top and bottom rather than being cropped — the
                  preview must show what will actually be posted.

                  The overlay is a SIBLING of the media, not a child: a gradient
                  behind a video's own controls would sit under them, and the
                  video is `object-contain` inside a black box — the overlay has
                  to cover the BOX, not the letterboxed picture inside it. */}
              <div className="relative aspect-[9/16] w-full overflow-hidden rounded-xl bg-black">
                <MediaSlide filename={filename} index={index} contain />
                {overlay}
              </div>
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>

      {filenames.length > 1 && (
        <Carousel
          setApi={setThumbApi}
          opts={{ containScroll: 'keepSnaps', dragFree: true }}
          className="w-full"
        >
          <CarouselContent className="-ml-2 flex-row justify-start">
            {filenames.map((filename, index) => (
              <CarouselItem
                key={`thumb-${filename}-${index}`}
                // 1:1 and a FIXED 72px, not a percentage. ReUI's example sizes
                // thumbs with basis-1/6, but it sits inside a `max-w-md`
                // (448px) wrapper — 16.7% of that is ~74px. This panel is `w-full`
                // and far wider, so the same percentage yields a much bigger
                // thumb. Pinning the px reproduces the example's actual size
                // instead of its ratio, whatever the panel measures.
                className="basis-[72px] cursor-pointer pl-2"
                onClick={() => onThumbClick(index)}
              >
                <div
                  className={cn(
                    // Only opacity animates. `transition-all` also animates every
                    // layout property, which on a row of thumbnails reads as a
                    // distracting swell each time the selection moves.
                    // No bg-black: the native example leaves the thumb bare, so
                    // only the SELECTED one is outlined (border-primary). A dark
                    // fill behind every thumb draws a black frame around all of
                    // them and buries the selection cue.
                    'relative aspect-square overflow-hidden rounded-lg border-2 transition-opacity',
                    index === selectedIndex
                      ? 'border-primary opacity-100'
                      : 'border-transparent opacity-40 hover:opacity-70',
                  )}
                >
                  <MediaSlide filename={filename} index={index} />
                </div>
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>
      )}
    </div>
  )
}

/**
 * One slide of media.
 *
 * A video key is played rather than shown as an image: `mediaProxyUrl` routes
 * reels through /videos, and an <img> pointed at one would render a blank box.
 */
function MediaSlide({
  filename,
  index,
  contain = false,
}: {
  filename: string
  index: number
  /** Fit the whole frame inside the slide instead of filling it. */
  contain?: boolean
}) {
  const isVideo = /\.(mp4|webm|mov|m4v)$/i.test(filename)
  if (isVideo) {
    return (
      <video
        src={mediaProxyUrl(filename)}
        controls
        playsInline
        preload="metadata"
        className="h-full w-full bg-black object-contain"
        aria-label={`Media ${index + 1}`}
      />
    )
  }
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={mediaProxyUrl(filename)}
      alt=""
      aria-label={`Media ${index + 1}`}
      className={cn('h-full w-full', contain ? 'object-contain' : 'object-cover')}
    />
  )
}
