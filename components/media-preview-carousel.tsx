'use client'

import { useCallback, useEffect, useState } from 'react'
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
 */
export function MediaPreviewCarousel({ filenames }: { filenames: string[] }) {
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
      <Carousel setApi={setMainApi} className="w-full">
        <CarouselContent>
          {filenames.map((filename, index) => (
            <CarouselItem key={`${filename}-${index}`}>
              <div className="relative aspect-[9/16] max-h-[60vh] overflow-hidden rounded-xl bg-muted">
                <MediaSlide filename={filename} index={index} />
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
          <CarouselContent className="-ml-2 flex-row">
            {filenames.map((filename, index) => (
              <CarouselItem
                key={`thumb-${filename}-${index}`}
                className="basis-1/5 cursor-pointer pl-2 sm:basis-1/6"
                onClick={() => onThumbClick(index)}
              >
                <div
                  className={cn(
                    'relative aspect-[9/16] overflow-hidden rounded-lg border-2 transition-all',
                    index === selectedIndex
                      ? 'border-primary opacity-100'
                      : 'border-transparent opacity-40 hover:opacity-70',
                  )}
                >
                  <MediaSlide filename={filename} index={index} small />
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
  small = false,
}: {
  filename: string
  index: number
  small?: boolean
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
      aria-label={small ? undefined : `Media ${index + 1}`}
      className="h-full w-full object-cover"
    />
  )
}
