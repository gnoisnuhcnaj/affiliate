'use client'

import { useEffect, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { InView } from '@/components/core/in-view'
import type { ContentForCarousel } from './content-carousel-modal'
import { ProductCarouselMorph } from './product-carousel-morph'
import { WorkspaceMorph } from './workspace-morph'
import { FreshnessBadge, useBusinessNow } from './use-business-now'
import { freshnessLabel } from '@/lib/day-window'
import {
  CREATION_METHOD_LABELS,
  JENIS_LABELS,
  mediaKindFor,
  mediaProxyUrl,
  type CreationMethod,
} from '@/lib/photos'
import type { LibraryProductRef } from '@/lib/api-library'

export interface ContentItem {
  id: string
  filename: string
  jenis: string
  judul: string | null
  /** ID Content "NNN-S/C/R" — absent on legacy snapshot callers. */
  contentCode?: string | null
  /**
   * How this asset was produced. Null/omitted for rows predating the column —
   * every consumer renders that as "Belum diisi" rather than failing.
   */
  creationMethod?: CreationMethod | null
  creatorId?: string | null
  creatorName?: string | null
  /**
   * Free-form labels (2026-10-07). Optional because legacy snapshot callers
   * build a `ContentItem` without them; consumers read `?? []`.
   */
  tags?: string[]
  tagIds?: string[]
  tagDetails?: import('@/lib/tag-registry').RegisteredTag[]
  videoFilename?: string | null
  /** Carousel slides in playback order (cover excluded). */
  slideFilenames?: string[]
  /** Featured products in order (ADR-0008) — [0] is the PRIMARY ({link}). */
  products: LibraryProductRef[]
  picName: string
  /** Team-member FK behind picName (present from the library list API). */
  picMemberId?: string | null
  uploadedAt: string
}

// Entrance stagger for the grid, applied to each morph trigger via variant
// propagation from the InView parent.
const CARD_VARIANTS = {
  hidden: { opacity: 0, scale: 0.95, filter: 'blur(6px)' },
  visible: { opacity: 1, scale: 1, filter: 'blur(0px)' },
}

/**
 * Thumbnail overlay: ID Content over jenis in the bottom-left, with the two
 * badges at the CORNERS rather than in the text rows.
 *
 *   top-left    — age ("New", "7 days"), the "is this fresh?" glance
 *   bottom-right — method ("AI Generate", "Belum diisi"), the "how was this
 *                  made?" glance
 *
 * Both moved out of the bottom text rows because they are metadata ABOUT the
 * asset, not part of its name: sharing a line with jenis made the eye read four
 * things as one sentence. Corners also survive truncation — the rows now have
 * the full card width for the code and jenis.
 *
 * The media itself identifies the item; product identity lives in the detail
 * modal.
 */
/**
 * The card box, shared by every thumbnail surface.
 *
 * `@container/card` is load-bearing, not decoration: the badges inside size
 * themselves against THIS box (see BADGE_SIZE). It is declared here, on the
 * card, rather than on the page, because the same page shows two very different
 * cards at once — the gallery grid and the Workspace's narrow left pane.
 *
 * The press sink targets `scale`, NOT `transform`. This card is a
 * `motion.button` carrying a `layoutId` (MorphingDialogTrigger), so Motion
 * rewrites the inline `transform` every frame of the shared-layout morph.
 * Tailwind's `active:scale-[0.98]` compiles to the STANDALONE `scale` property,
 * which composes with Motion's transform instead of fighting it — the same
 * reasoning that keeps the Reorder strip free of transform transitions
 * (product-photo-strip.tsx). Animating `transform` here would make the morph
 * interpolate, i.e. laggy.
 */
const CARD_SHELL =
  'group relative overflow-hidden rounded-[20px] border bg-card text-left @container/card active:scale-[0.98] transition-[scale] duration-150 ease-out'

/**
 * Badge geometry, in three tiers.
 *
 * One pill serves cards of very different widths: the gallery grid runs ~259px
 * at a 1470px window, while the Workspace's left pane is ~162px. At the base
 * size the same 66px pill is 26% of the first and 35% of the second — a label
 * on one card and a banner on the other. The steps keep it near a quarter of
 * the card at every size, which is the proportion the gallery was approved at.
 *
 * Measured on a real 162px card: 9px/4px = 57px (35%), 8px/4px = 52px (32%),
 * 8px/2px = 48px (30%), 7px/2px = 42px (26%). The middle tier is the default
 * landing spot for the left pane; the smallest is there for narrow windows,
 * where the pane shrinks further.
 *
 * Container queries, not media queries: both cards are on screen at the SAME
 * time, so the viewport cannot tell them apart — the card's own width can. And
 * because `container-type: inline-size` measures the LAYOUT box, transforms do
 * not affect it: the badge holds its size for the whole morph flight instead of
 * resizing frame by frame.
 *
 * Exported because the Workspace's left pane draws one more pill in this
 * vocabulary — the "Isi TikTok" backlog mark — and it must sit at the same size
 * as the card's own badges, on the same card.
 */
export const BADGE_SIZE =
  'px-1.5 py-px text-[10px] font-semibold leading-4 @max-[200px]/card:px-1 @max-[200px]/card:text-[8px] @max-[200px]/card:leading-3 @max-[150px]/card:px-0.5 @max-[150px]/card:text-[7px] @max-[150px]/card:leading-[10px]'

/**
 * Corner insets, matching the overlay's own padding so all four corners sit at
 * the same distance from the edge. They step down with the badges: 16px is 6%
 * of a gallery card but 10% of a left-pane one.
 *
 * Exported alongside `BADGE_SIZE`: the Brand Product gallery draws the same
 * freshness pill in the same corner, and sharing these is what keeps the two
 * surfaces from drifting apart by a few pixels.
 */
export const CORNER_INSET = 'left-4 top-4'
export const OVERLAY_INSET = 'px-4 pb-4 @max-[200px]/card:px-3 @max-[200px]/card:pb-3'

/**
 * Small pill naming how the asset was produced.
 *
 * NULL is rendered, not skipped: an asset with no method is "Belum diisi"
 * (dimmer) rather than badge-less, so it can't be confused with an asset for
 * which the concept doesn't apply. Reads as the worklist the filter exposes.
 */
function CreationBadge({ method }: { method?: CreationMethod | null }) {
  if (method === null || method === undefined) {
    return (
      <span className={`shrink-0 whitespace-nowrap rounded-full bg-white/15 font-medium text-white/70 shadow-sm ${BADGE_SIZE}`}>
        Belum diisi
      </span>
    )
  }
  return (
    <span className={`shrink-0 whitespace-nowrap rounded-full bg-white/90 text-black shadow-sm ${BADGE_SIZE}`}>
      {CREATION_METHOD_LABELS[method]}
    </span>
  )
}

export function CardOverlay({ photo, now }: { photo: ContentItem; now: Date | null }) {
  // null until the client settles "today" — the badge simply isn't rendered
  // for that first paint, which keeps server and client markup identical.
  const freshness = now ? freshnessLabel(photo.uploadedAt, now) : null
  return (
    <>
      {/* Age, top-left. Floats on the photo rather than in a gradient: at the
          top edge there is no text under it to keep legible. */}
      <div className={`absolute flex ${CORNER_INSET}`}>
        <FreshnessBadge label={freshness} className={BADGE_SIZE} />
      </div>
      <div className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent ${OVERLAY_INSET}`}>
        {/* `justify-between` puts the method badge on the card's bottom-RIGHT
            edge while keeping it on the gradient, so it stays legible over any
            photo. The code truncates instead of pushing the badge out.

            At the narrowest tier the two CANNOT share the row — a 42px badge
            leaves 20px for the code, which renders "0…". So they stack: the
            code keeps the full width and the badge drops to its own line,
            still right-aligned. The gradient grows with the content. */}
        <div className="flex items-end justify-between gap-2 @max-[150px]/card:flex-col @max-[150px]/card:items-end @max-[150px]/card:gap-1">
          <div className="min-w-0 @max-[150px]/card:w-full">
            <span className="block truncate font-mono text-sm font-medium text-white drop-shadow-md">
              {photo.contentCode ?? '—'}
            </span>
            <span className="block truncate text-xs text-white/75 drop-shadow-md">
              {JENIS_LABELS[photo.jenis] ?? photo.jenis}
            </span>
          </div>
          <CreationBadge method={photo.creationMethod} />
        </div>
      </div>
    </>
  )
}

/**
 * The card's visuals — cover media and the corner overlay.
 *
 * Extracted so every surface renders the same card: the preview morph, the
 * Workspace morph, and the Workspace's left-panel rows. The overlay the user
 * asked to keep must not exist in two copies that drift — the panel row used to
 * carry only a bare thumbnail, which is why it looked like a different thing.
 */
export function ContentCardMedia({ photo, now }: { photo: ContentItem; now: Date | null }) {
  // A reel has no photo at all: its only media is the video.
  const cover = photo.filename || photo.videoFilename || ''
  return (
    <>
      {/* A carousel's cover may be a video too — render it as one. */}
      {mediaKindFor(cover) === 'video' ? (
        <video
          src={mediaProxyUrl(cover)}
          muted
          playsInline
          preload="metadata"
          aria-label="Video konten"
          className="aspect-[4/5] w-full bg-black object-cover"
        />
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={mediaProxyUrl(cover)}
          alt="Foto produk"
          loading="lazy"
          decoding="async"
          className="aspect-[4/5] w-full object-cover"
        />
      )}
      <CardOverlay photo={photo} now={now} />
    </>
  )
}

export function ContentGrid({
  initialPhotos,
  autoOpenItemId,
  renderWorkspace,
  openItemId,
  onSelectItem,
}: {
  initialPhotos: ContentItem[]
  /** Deep-linked item whose preview opens on load (?item=…); ignored if absent. */
  autoOpenItemId?: string | null
  /**
   * Workspace mode (ADR-0028). When given, a card morphs into the three-pane
   * Workspace instead of the Content preview, and reels open it too — a reel
   * has no slides to page through, so a preview was never useful for one.
   *
   * The morph trigger must be the card that was clicked: Motion's shared layout
   * needs a trigger on BOTH ends of the animation. So the caller renders the
   * Workspace inside this card's morph dialog, and switching Content afterwards
   * happens INSIDE the already-open dialog — which is what makes it instant
   * instead of a second morph per click.
   */
  /**
   * Renders the Workspace for a card. The returned value may be a FUNCTION of
   * the shared-layout id, so the caller can put that id on the element that
   * should morph (the centre pane) rather than on the whole dialog box.
   */
  renderWorkspace?: (item: ContentItem) => React.ReactNode | ((morphLayoutId: string) => React.ReactNode)
  /** The Content whose Workspace is open, or null. Only that card mounts a dialog. */
  openItemId?: string | null
  /** Called with the clicked card's id, before the morph dialog opens. */
  onSelectItem?: (id: string) => void
}) {
  const router = useRouter()

  // Image-backed items go through the morph carousel; reels render as their
  // own inline player cards (the morph dialog is image-only).
  const imageItems = useMemo(() => initialPhotos.filter((p) => p.jenis !== 'reel'), [initialPhotos])
  const reels = useMemo(() => initialPhotos.filter((p) => p.jenis === 'reel'), [initialPhotos])
  const carouselItems = useMemo<ContentForCarousel[]>(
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

  // Null until the client settles "today", so the age badge never causes a
  // hydration mismatch (see useBusinessNow).
  const now = useBusinessNow()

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
        {/* Two modes, one card.

            Workspace mode (`renderWorkspace`): EVERY item morphs into the
            three-pane Workspace (ADR-0028), reels included — a reel has no
            slides to page through, so the old preview was never useful for one.

            Preview mode: the card keeps its original behaviour — the Content
            preview carousel for images, an inline player for reels. */}
        {renderWorkspace
          ? initialPhotos.map((photo) => (
              <WorkspaceMorph
                key={photo.id}
                label={photo.contentCode ?? ''}
                cardVariants={CARD_VARIANTS}
                cardClassName={CARD_SHELL}
                card={<ContentCardMedia photo={photo} now={now} />}
                onSelect={() => onSelectItem?.(photo.id)}
              >
                {/* Only the SELECTED card gets a dialog body. Passing it to
                    every card opened every dialog at once — one overlay per
                    thumbnail, stacked on top of each other. */}
                {photo.id === openItemId ? renderWorkspace(photo) : undefined}
              </WorkspaceMorph>
            ))
          : imageItems.map((photo, index) => (
              <ProductCarouselMorph
                key={photo.id}
                products={carouselItems}
                initialIndex={index}
                autoOpen={photo.id === autoOpenItemId}
                onPhotoDeleted={() => router.refresh()}
                cardVariants={CARD_VARIANTS}
                cardClassName={CARD_SHELL}
                card={<ContentCardMedia photo={photo} now={now} />}
              />
            ))}

        {/* Reels as inline players — preview mode only. Workspace mode routes
            them through the morph above, like every other item. */}
        {!renderWorkspace &&
          reels.map((photo) => (
            <div
              key={photo.id}
              ref={photo.id === autoOpenItemId ? reelRef : undefined}
              className={CARD_SHELL}
            >
              <video
                src={`/videos/${photo.videoFilename ?? ''}`}
                controls
                preload="metadata"
                className="aspect-[4/5] w-full bg-black object-cover"
              />
              <CardOverlay photo={photo} now={now} />
            </div>
          ))}
      </div>
    </InView>
  )
}
