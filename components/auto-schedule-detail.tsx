'use client'

import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MediaPreviewCarousel } from './media-preview-carousel'
import type { ReactNode } from 'react'
import type { QueueContentGroupView } from './auto-schedule-types'

/**
 * The right pane's header once a Content is chosen: how to get back, which
 * Content this is, its media, and — beside the media — everything that is read
 * or acted on while writing: the shared caption/comment editors, then the
 * per-platform status rows underneath them.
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

export function AutoScheduleDetail({
  group,
  onBack,
  children,
}: {
  group: QueueContentGroupView
  onBack: () => void
  /** The caption and comment editors for this Content. */
  children?: ReactNode
}) {
  // With no media the carousel renders nothing, so the fixed 340px column would
  // be a hole the editors are pushed past. One column instead.
  const hasMedia = (group.mediaFilenames?.length ?? 0) > 0

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft />
          Ringkasan
        </Button>
        <span className="font-mono text-xs text-muted-foreground">
          {group.contentCode ?? group.contentId}
        </span>
      </div>

      <div className="@container">
        <div className={hasMedia ? COLUMNS_WITH_MEDIA : 'grid grid-cols-1'}>
          {hasMedia && <MediaPreviewCarousel filenames={group.mediaFilenames ?? []} />}
          {children}
        </div>
      </div>
    </div>
  )
}
