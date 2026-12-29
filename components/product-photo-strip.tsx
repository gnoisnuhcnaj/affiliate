'use client'

import { useEffect, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import { Reorder } from 'motion/react'
import { BorderTrail } from '@/components/core/border-trail'
import { VideoStripThumbnail } from '@/components/video-strip-thumbnail'
import { alignStripThumb } from '@/lib/strip-align'
import { STRIP_SPRING, useStripSelectGuard } from '@/lib/strip-reorder'

/**
 * Thumbnail strip of the Register Produk photo queue, styled after the
 * floating variant strip in product-carousel-modal.tsx (same w-36 thumbs,
 * vertical centering and max-h scroll): a single column hanging LEFT of the
 * 9:16 preview card at lg+ (absolute, so its presence never shifts the
 * card), an inline horizontal scroller below the card on narrow screens
 * (the dialog's scroll container would clip an absolute element below lg).
 *
 * The strip is ALWAYS rendered: with an empty queue it shows one dashed
 * placeholder slot marking where the Cover will land, so the three-pane
 * composition [strip | preview | form] is stable from the first paint.
 *
 * "Cover" is a SLOT ROLE, not a locked photo: the pill sits on slot 0 and
 * whatever photo occupies that slot becomes products.photoFilename on
 * submit. Any photo can take it — every slot is draggable via Motion's
 * Reorder components (lib/strip-reorder.ts), and clicks / Enter / Space
 * select.
 */
export function ProductPhotoStrip<T extends { url: string; kind?: 'photo' | 'video'; thumbnailUrl?: string }>({
  items,
  selectedIndex,
  onSelect,
  onReorder,
  videoPreviewTimes = {},
}: {
  /** Queued photos, in queue order (generic: callers keep their richer shape). */
  items: T[]
  videoPreviewTimes?: Readonly<Record<string, number>>
  selectedIndex: number
  onSelect: (index: number) => void
  /** Receives the reordered queue; upstream owns the list state. Without it the order is fixed. */
  onReorder?: (next: T[]) => void
}) {
  // Motion Reorder owns the gesture AND the slide-aside animation; the guard
  // only suppresses the phantom click browsers fire after a drop.
  const { markDragStart, markDragEnd, consumeClick } = useStripSelectGuard()
  const [draggingUrl, setDraggingUrl] = useState<string | null>(null)
  const [brokenThumbnails, setBrokenThumbnails] = useState<ReadonlySet<string>>(new Set())
  // Theme-driven selection styling, same pair as the carousel variant strip.
  const { resolvedTheme } = useTheme()
  const isDarkTheme = resolvedTheme === 'dark'
  // Same recipe as the registered carousel strip (which feels right): STRING
  // values and ONE definite axis. Auto-detect + object values made this strip
  // feel off — Motion measures/animates best with primitives and a pinned
  // direction. The track still flips direction at lg, so mirror the CSS
  // breakpoint here instead of relying on detection.
  const [isLg, setIsLg] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true,
  )
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const onChange = () => setIsLg(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  const urls = items.map((item) => item.url)
  const byUrl = new Map(items.map((item) => [item.url, item]))

  // Align the selected thumbnail whenever the preview moves (upload jump,
  // keyboard, click). Shared embla behavior with the registered-product
  // carousel strip (lib/strip-align.ts): Cover start-aligns to the leading
  // edge, slides 2..N land dead-center — smooth.
  const stripRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const container = stripRef.current
    if (!container) return
    alignStripThumb(container, selectedIndex)
    // Re-run on queue-size changes too: the first upload keeps
    // selectedIndex at 0 (unchanged), yet the newly appeared spacer/thumbs
    // shift the layout — without this the cover would sit mid-strip until
    // some other interaction happened to fire the effect.
  }, [selectedIndex, items.length])

  return (
    <div
      ref={stripRef}
      // base (<lg): inline row under the preview card inside the dialog's
      // scrollable column. lg+: floats left of the card like the carousel
      // variant strip, TOP-ALIGNED with the card's upper edge, capped height,
      // scrolls if the queue outgrows the cap. mr-5 mirrors the carousel's
      // effective visual gap (its 4.25rem margin minus its px-12 gutter).
      //
      // The cap is spelled out LONGHAND in every `lg:` class rather than set
      // once as `--strip-cap` and read back with `var()`. Safari does not
      // reliably resolve a custom property declared inside a media query when
      // `var()` consumes it in another rule there: `max-height` silently
      // computed to `none`, the strip grew to the full queue height (4 media =
      // 1284px), and — being absolutely positioned in an `overflow-visible`
      // wrapper — it covered the preview card and the form beside it. Same
      // dialog, Chromium only: Ego looked fine (2026-09-25).
      //
      // The pb on the Group below repeats the same expression for the same
      // reason; that one cannot read a variable either.
      className="mt-3 w-full overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:absolute lg:top-0 lg:right-full lg:mr-5 lg:mt-0 lg:w-36 lg:overflow-y-auto lg:max-h-[min(calc(100dvh-120px),853px)]"
    >
      {/* The Reorder.Group IS the flex track. axis mirrors the CSS breakpoint
          explicitly (horizontal <lg, vertical ≥lg) — same pinned-direction
          recipe as the registered carousel strip; Motion's auto-detect made
          this one feel off. It carries the embla trick once the queue
          overflows (3+ slides): BOTTOM-only padding of half-window minus
          half-thumb at lg+, so the LAST slide can land dead-center.
          Deliberately no top padding: the cover then starts at content-y 0
          and mathematically can never sit below the strip's leading edge (it
          only ever scrolls up out of view, like any normal scroller) — a
          symmetric py- padding let mid-strip scroll positions sink the cover
          ~30px below the preview pane's top line. With 1-2 slides the strip
          stays natural — Cover flush at the top, no scroll, no phantom gap. */}
      <Reorder.Group
        as="div"
        axis={isLg ? 'y' : 'x'}
        values={urls}
        onReorder={(nextUrls) => {
          onReorder?.(
            nextUrls
              .map((u) => byUrl.get(u))
              .filter((item): item is T => item !== undefined),
          )
        }}
        className={`flex w-full gap-3 lg:flex-col ${
          // Same expression as the container's max-h, spelled out again: see the
          // Safari note there. Half the cap minus half a thumb is what lets the
          // LAST slide scroll to dead-centre (lib/strip-align.ts).
          items.length > 2 ? 'lg:pb-[calc(min(100dvh-120px,853px)/2-8rem)]' : ''
        }`}
      >
        {items.length === 0 && (
          <div
            // Empty queue: a dashed placeholder marks the Cover slot so the
            // strip's presence (and the composition) is stable from the start.
            aria-hidden
            className="relative aspect-[9/16] w-20 shrink-0 rounded-xl border-2 border-dashed border-muted-foreground/30 lg:w-full"
          >
            <span className="absolute left-2 top-2 rounded bg-background/80 px-1.5 text-xs font-medium text-muted-foreground">
              Cover
            </span>
          </div>
        )}
        {items.map(({ url, kind, thumbnailUrl }, index) => (
          <Reorder.Item
            key={url}
            value={url}
            as="div"
            drag={onReorder ? undefined : false}
            transition={STRIP_SPRING}
            whileDrag={{ scale: 1.07 }}
            onDragStart={() => {
              markDragStart()
              setDraggingUrl(url)
            }}
            onDragEnd={() => {
              markDragEnd()
              setDraggingUrl(null)
            }}
            data-strip-slot
            data-strip-index={index}
            onClick={(e) => {
              consumeClick(e)
              onSelect(index)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect(index)
              }
            }}
            tabIndex={0}
            role="button"
            aria-label={`Foto ${index + 1} dari ${items.length}`}
            aria-current={index === selectedIndex}
            // NO transition-all here (unlike the old version): CSS transform
            // transitions fight Motion's per-frame transform writes and make
            // the drag feel laggy — the registered strip keeps its Item bare
            // too. Appearance fades animate via the property-specific list.
            // No theme-contrast border: selection reads through the dim/blur
            // difference and the BorderTrail comet instead.
            className={`relative aspect-[9/16] w-20 shrink-0 overflow-hidden bg-black dark:bg-muted ${onReorder ? 'touch-none cursor-grab active:cursor-grabbing' : 'cursor-pointer'} rounded-xl shadow-md transition-[box-shadow,opacity,filter] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:opacity-100 focus-visible:blur-none lg:w-full ${
              // Live drag feedback: lift the slot being carried around.
              draggingUrl === url ? 'z-20 cursor-grabbing shadow-2xl ring-2 ring-primary' : ''
            } ${
              index === selectedIndex
                ? ''
                : // Unselected neighbors sit back: dimmed AND slightly blurred,
                  // so the previewed photo clearly leads the column. The thumb
                  // being carried escapes the blur — a blurred drag looks broken.
                  `opacity-60 ${draggingUrl === url ? '' : 'blur-[1px]'} hover:opacity-100 hover:blur-none`
            }`}
          >
            {/* pointer-events-none: WebKit treats every <img> as natively
                draggable — without this a real drag starts an HTML5 image drag
                (dragstart) that kills all further pointer events and the
                reorder gesture dies on the spot. Same guard as the carousel
                variant strip. Videos carry the same guard so a stray drag on a
                slide thumbnail can't start a native gesture either. */}
            {thumbnailUrl && !brokenThumbnails.has(thumbnailUrl) ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={thumbnailUrl} alt="" draggable={false} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBrokenThumbnails((before) => new Set(before).add(thumbnailUrl))} className="pointer-events-none h-full w-full object-contain" />
            ) : kind === 'video' ? (
              <VideoStripThumbnail key={url} src={url} previewTime={videoPreviewTimes[url] ?? 0} />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={url} alt="" draggable={false} loading="lazy" decoding="async" className="pointer-events-none h-full w-full object-contain" />
            )}
            {index === selectedIndex && (
              // Selected-slot beacon: a comet riding the border (single
              // instance per strip — see BorderTrail's perf notes). Glow is
              // scaled to this small thumb, NOT the snippet's 140px shadows.
              <BorderTrail
                size={36}
                transition={{ duration: 3 }}
                style={{
                  boxShadow: isDarkTheme
                    ? '0 0 8px 1px rgb(255 255 255 / 30%)'
                    : '0 0 8px 1px rgb(0 0 0 / 20%)',
                }}
              />
            )}
            {index === 0 && (
              <span className="absolute left-2 top-2 rounded bg-background/80 px-1.5 text-xs font-medium">Cover</span>
            )}
          </Reorder.Item>
        ))}
      </Reorder.Group>
    </div>
  )
}
