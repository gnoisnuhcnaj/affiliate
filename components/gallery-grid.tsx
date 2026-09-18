'use client'

import { useEffect, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Images } from 'lucide-react'
import { InView } from '@/components/core/in-view'
import type { ProductForCarousel } from './product-carousel-modal'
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

export interface GalleryPhoto {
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
 * Bottom overlay shared by every card variant: ID Content on the first line,
 * jenis below — both left-aligned. The media itself identifies the item;
 * product identity lives in the detail modal.
 */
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
      <span className="shrink-0 whitespace-nowrap rounded-full bg-white/15 px-1.5 py-px text-[10px] font-medium leading-4 text-white/70 shadow-sm">
        Belum diisi
      </span>
    )
  }
  return (
    <span className="shrink-0 whitespace-nowrap rounded-full bg-white/90 px-1.5 py-px text-[10px] font-semibold leading-4 text-black shadow-sm">
      {CREATION_METHOD_LABELS[method]}
    </span>
  )
}

export function CardOverlay({ photo, now }: { photo: GalleryPhoto; now: Date | null }) {
  // null until the client settles "today" — the badge simply isn't rendered
  // for that first paint, which keeps server and client markup identical.
  const freshness = now ? freshnessLabel(photo.uploadedAt, now) : null
  return (
    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-4 pb-4">
      <span className="block truncate font-mono text-sm font-medium text-white drop-shadow-md">
        {photo.contentCode ?? '—'}
      </span>
      {/* Jenis on the left, freshness badge right beside it. The badge shrinks
          never (whitespace-nowrap) while the text truncates, so a long jenis
          never squeezes "New" out of the card. */}
      <div className="flex items-baseline gap-1.5">
        <span className="truncate text-xs text-white/75 drop-shadow-md">
          {JENIS_LABELS[photo.jenis] ?? photo.jenis}
        </span>
        {/* Metode creation next to jenis: both answer "what is this?" at a
            glance, so they read as one line of labels. A row with no method
            gets a dimmed "Belum diisi" instead of nothing — an absent badge
            would be indistinguishable from "not applicable". */}
        <CreationBadge method={photo.creationMethod} />
        <FreshnessBadge label={freshness} />
      </div>
    </div>
  )
}

/**
 * The card's visuals — cover media, slide-count pill, bottom overlay.
 *
 * Extracted so every surface renders the same card: the preview morph, the
 * Workspace morph, and the Workspace's left-panel rows. The overlay the user
 * asked to keep must not exist in two copies that drift — the panel row used to
 * carry only a bare thumbnail, which is why it looked like a different thing.
 */
export function GalleryCardMedia({ photo, now }: { photo: GalleryPhoto; now: Date | null }) {
  return (
    <>
      {/* A carousel's cover may be a video — render it as one. */}
      {mediaKindFor(photo.filename) === 'video' ? (
        <video
          src={mediaProxyUrl(photo.filename)}
          muted
          playsInline
          preload="metadata"
          aria-label="Video konten"
          className="aspect-[4/5] w-full bg-black object-cover"
        />
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={mediaProxyUrl(photo.filename)}
          alt="Foto produk"
          loading="lazy"
          decoding="async"
          className="aspect-[4/5] w-full object-cover"
        />
      )}
      {photo.jenis === 'carousel' && (photo.slideFilenames?.length ?? 0) > 0 && (
        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
          <Images className="h-3 w-3" aria-hidden />
          {1 + (photo.slideFilenames?.length ?? 0)}
        </span>
      )}
      <CardOverlay photo={photo} now={now} />
    </>
  )
}

export function GalleryGrid({
  initialPhotos,
  autoOpenItemId,
  renderWorkspace,
  openItemId,
  onSelectItem,
}: {
  initialPhotos: GalleryPhoto[]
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
  renderWorkspace?: (item: GalleryPhoto) => React.ReactNode | ((morphLayoutId: string) => React.ReactNode)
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
                cardClassName="group relative overflow-hidden rounded-[20px] border bg-card text-left"
                card={<GalleryCardMedia photo={photo} now={now} />}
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
                cardClassName="group relative overflow-hidden rounded-[20px] border bg-card text-left"
                card={<GalleryCardMedia photo={photo} now={now} />}
              />
            ))}

        {/* Reels as inline players — preview mode only. Workspace mode routes
            them through the morph above, like every other item. */}
        {!renderWorkspace &&
          reels.map((photo) => (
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
              <CardOverlay photo={photo} now={now} />
            </div>
          ))}
      </div>
    </InView>
  )
}
