'use client'

import { MediaPreviewCarousel } from './media-preview-carousel'
import type { ReactNode } from 'react'
import type { QueueContentGroupView } from './auto-schedule-types'

/**
 * The right pane's header once a Content is chosen: its media, and — beside the
 * media — everything that is read or acted on while writing: the shared
 * caption/comment editors, then the per-platform status rows underneath them.
 *
 * The media keeps a FIXED 340px column instead of sharing the width evenly. It
 * is the one part whose shape must match what is actually posted, so it does not
 * shrink to give the editors room; the editors take whatever is left.
 *
 * `children` becomes ONE grid item, so callers pass everything destined for the
 * right column as a single wrapping element. Passing two siblings would make the
 * second one a third column that does not exist — it would wrap under the media.
 * The platform rows used to span the whole pane as a sibling outside this grid;
 * they moved in beside the editors on 2026-09-16 (ADR-0025).
 *
 * The per-platform cards that used to sit below are gone. Their status and
 * actions now live in the publication accordion, so keeping the cards meant
 * showing the same target twice — and offering two competing ways to post it.
 *
 * The header row is gone too (2026-09-18). It held a "Ringkasan" button and the
 * Content's code; the code now rides ON the media as an overlay, the way
 * `/content` shows it (`gallery-grid.tsx`), so the pane starts with the picture
 * instead of with a strip of chrome above it. `onBack` went with the button:
 * the caller owns the way back, and on a wide screen clicking another card in
 * the list does the same thing in one gesture.
 */

/**
 * Two columns once the pane is wide enough for them.
 *
 * A container query rather than a media query: what has to fit is the PANE, and
 * the pane is resizable (ADR-0024) — the viewport says nothing about it. Narrow,
 * the columns stack, so the editors stay readable in a squeezed pane.
 *
 * The threshold is measured against the pane's OWN width, which is far smaller
 * than the window: the dashboard chrome eats 272px (224px sidebar + 48px gutter),
 * the pane is 60% of what is left, and its p-3 plus the scrollbar take ~30px
 * more. A 1280px window therefore gives this container only ~575px. An earlier
 * 640px threshold was never reached at ordinary window sizes, so the columns
 * silently never split — that is what this number is protecting against.
 * Re-measure, do not guess, if the chrome or the default pane split changes.
 *
 * 560px leaves the editors ~220px beside the fixed 340px media column, which is
 * the narrowest a caption box stays usable at.
 *
 * Note the nesting: a container's own classes cannot respond to the container it
 * declares, so the `@container` wrapper and the grid that reacts to it are two
 * separate elements.
 */
const COLUMNS_WITH_MEDIA = 'grid min-w-0 grid-cols-1 gap-4 @[560px]:grid-cols-[340px_minmax(0,1fr)]'

/**
 * The code and PIC, drawn over the bottom of the media.
 *
 * Measured against the OPENED Content on /content (`product-carousel-modal.tsx`),
 * not its grid thumbnail — the thumbnail's overlay is a 14px code on a scrim
 * that only reaches as high as the text, while the opened view is a 24px title
 * on a 160px `h-40` scrim that fades out well above it. The larger treatment is
 * the one that belongs here: this pane shows the Content at 340px wide, the
 * same "one Content, opened" situation, and the operator is reading it rather
 * than scanning a list of them.
 *
 * Scrim and text are separate elements for the same reason they are there: the
 * scrim's height is what makes the fade gradual, and a padding box sized to the
 * text could never be 160px tall. The scrim is `pointer-events-none` so it
 * never swallows a click meant for the media; nothing in either is interactive.
 */
function MediaOverlay({ code, picName }: { code: string | null; picName: string | null }) {
  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/70 to-transparent" />
      {/* Code left, PIC right, on ONE line — the two ends answer different
          questions (which Content, and whose it is), so they are separated
          rather than stacked. `items-end` puts the PIC's baseline at the same
          bottom inset the title sits on.

          The CODE never shrinks and the PIC gives way first: `shrink-0` on the
          code, `min-w-0 truncate` on the name. That ordering is deliberate —
          without the code the operator cannot tell which Content this is, while
          a clipped name is still recognisable and is only attribution. Measured
          with a 42-character name: the code holds its full width and the name
          truncates inside the frame, with no overlap. The stage's own
          `overflow-hidden` bounds the code if a malformed one ever ran long.

          The PIC renders only when a name exists, so the code keeps the line to
          itself otherwise. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-2 p-6">
        <h3 className="shrink-0 text-2xl font-bold leading-snug text-white drop-shadow-lg">
          {code ?? '—'}
        </h3>
        {picName && (
          <span className="min-w-0 truncate text-base text-white drop-shadow-md">{picName}</span>
        )}
      </div>
    </>
  )
}

export function AutoScheduleDetail({
  group,
  children,
}: {
  group: QueueContentGroupView
  /** The caption and comment editors for this Content. */
  children?: ReactNode
}) {
  // With no media the carousel renders nothing, so the fixed 340px column would
  // be a hole the editors are pushed past. One column instead.
  const hasMedia = (group.mediaFilenames?.length ?? 0) > 0

  return (
    <div className="@container">
      <div className={hasMedia ? COLUMNS_WITH_MEDIA : 'grid grid-cols-1'}>
        {hasMedia && (
          <MediaPreviewCarousel
            filenames={group.mediaFilenames ?? []}
            overlay={<MediaOverlay code={group.contentCode} picName={group.picName} />}
          />
        )}
        {children}
      </div>
    </div>
  )
}
