'use client'

import { CircleAlert, CircleCheck, CircleX, Clock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BorderTrail } from '@/components/core/border-trail'
import { GalleryCardMedia } from './gallery-grid'
import { useBusinessNow } from './use-business-now'
import type { ChipState, WorkspaceRow } from '@/lib/workspace-rows'

/**
 * The Workspace's left pane (ADR-0028): one small card per Content, the WHOLE
 * library, newest first.
 *
 * The card is square-ish and vertical — a thumbnail with the platform chips
 * under it — because the pane is only ~18% of the workspace. The wide card the
 * queue page uses would leave two rows visible here.
 *
 * The chip state is NOT computed here: it arrives on `row.chips`, shaped by the
 * pure `lib/workspace-rows.ts` that the endpoint also uses. A rule that only
 * lived in this component could not be tested at all in this repo.
 */

const CHIP: Record<ChipState, { icon: typeof CircleCheck; tone: string; label: string }> = {
  completed: { icon: CircleCheck, tone: 'text-success', label: 'Terunggah' },
  pending: { icon: Clock, tone: 'text-warning', label: 'Menunggu' },
  // Mid-flight, and it will land on one of the other three. Its own glyph would
  // imply a stable state it is not.
  progress: { icon: Clock, tone: 'text-warning', label: 'Dikirim' },
  failed: { icon: CircleAlert, tone: 'text-destructive', label: 'Gagal' },
  // Deliberately not "no account": a missing row can mean the platform is
  // already published, or that no Akun matches — the honest claim is that
  // nothing is queued.
  'no-queue': { icon: CircleX, tone: 'text-muted-foreground', label: 'Tidak ada antrean' },
}

function PlatformChip({ platform, state }: { platform: string; state: ChipState }) {
  const { icon: Icon, tone, label } = CHIP[state]
  return (
    <span title={`${platform} · ${label}`} className="inline-flex items-center gap-1">
      <Icon className={cn('size-3.5 shrink-0', tone)} aria-hidden="true" />
      <span className="sr-only">
        {platform}: {label}
      </span>
    </span>
  )
}

export function WorkspaceList({
  rows,
  selectedId,
  onSelect,
}: {
  rows: WorkspaceRow[]
  selectedId: string | null
  onSelect: (contentId: string) => void
}) {
  // Null until the client settles "today", so the freshness badge never causes
  // a hydration mismatch (same rule as the grid).
  const now = useBusinessNow()

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">Belum ada konten di library.</p>
  }

  return (
    // The scrollbar sits ON the pane's border: the scroller is pulled out by
    // the pane's whole right padding (`-mr-6`), so the bar's right edge lands
    // on the border line rather than floating 14px inside it.
    //
    // `pr-4` is then the SMALLEST padding that keeps the card's own 24px
    // intact: the bar (10px) plus this (14px) together fill the 24px, so the
    // card still stops at the same place from either edge — measured 25/25.
    // Padding for the bar without pulling the scroller out would count it twice
    // and push the card 10px too far left; pulling the scroller out without
    // padding would run the card underneath the bar.
    <div className="-mr-6 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-4">
      {rows.map((row) => {
        const selected = row.contentId === selectedId
        return (
          <button
            key={row.contentId}
            type="button"
            onClick={() => onSelect(row.contentId)}
            aria-current={selected}
            className={cn(
              // No box at all: no background, no border. The row IS the
              // thumbnail and its chips, so nothing grey can sit outside the
              // image — the grey box the operator saw was this element's own
              // `bg-muted` on the selected row.
              'relative flex flex-col gap-2 rounded-xl text-left transition-colors',
            )}
          >
            {/* Selected-row beacon: the same comet that rides the selected
                thumb in the queue list and the media strip, so "this one is
                chosen" reads identically everywhere.

                It IS the selection indicator here — the row draws no border and
                no ring, for the reason the queue card records: every static
                frame tried there read as a defect.

                ONE instance is ever mounted, for the selected row alone, which
                is what keeps the animation cheap (see BorderTrail's notes). */}
            {/* Keyed on the row so a new selection remounts the comet rather
                than inheriting the previous row's finished animation. */}
            {selected && <BorderTrail key={row.contentId} size={36} transition={{ type: 'tween', repeat: Infinity, duration: 4, ease: 'linear' }} />}
            {/* The SAME card as the gallery's — media and the
                ID/jenis/metode/freshness overlay — because a Content should
                not look like a different thing depending on where you see it.
                `relative` + `overflow-hidden` is what the overlay anchors to
                and what keeps it inside the rounded corner.

                `@container/card` is what lets the badges inside size themselves
                against THIS thumbnail: it is ~162px here against ~259px in the
                gallery, and a pill that reads as a label on one is a banner on
                the other. See BADGE_SIZE in gallery-grid.tsx. */}
            <div className="relative w-full overflow-hidden rounded-lg @container/card">
              <GalleryCardMedia photo={row.photo} now={now} />
            </div>

            {/* Every platform, always, in the project's fixed order: the eye
                learns the column once instead of re-reading each card. */}
            <div className="flex items-center gap-2 px-2 pb-1">
              {row.chips.map((chip) => (
                <PlatformChip key={chip.platform} platform={chip.platform} state={chip.state} />
              ))}
            </div>
          </button>
        )
      })}
    </div>
  )
}
