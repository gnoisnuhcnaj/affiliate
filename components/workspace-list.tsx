'use client'

import { CircleAlert, CircleCheck, CircleX, Clock } from 'lucide-react'
import { cn } from '@/lib/utils'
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
    // `-mr-2.5` pulls the scroller 10px INTO the pane's right padding, which is
    // exactly the width of the scrollbar — so the bar sits in the padding and
    // the card keeps its full 24px on BOTH sides.
    //
    // No matching `pr`: adding one puts the 10px back and the padding goes
    // asymmetric again (measured 25px left / 35px right). The scrollbar already
    // reserves its own space; padding for it as well counts it twice.
    <div className="-mr-2.5 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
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
              'flex flex-col gap-1.5 rounded-xl text-left transition-colors',
            )}
          >
            {/* The SAME card as the gallery's — media, slide-count pill, and
                the ID/jenis/metode/freshness overlay — because a Content should
                not look like a different thing depending on where you see it.
                `relative` + `overflow-hidden` is what the overlay anchors to
                and what keeps it inside the rounded corner. */}
            <div
              className={cn(
                // Selection hugs the THUMBNAIL's own edge rather than drawing a
                // box around it — the ring is the card's border, so there is
                // still nothing outside the image.
                'relative w-full overflow-hidden rounded-lg transition-shadow',
                selected && 'ring-2 ring-foreground/40',
              )}
            >
              <GalleryCardMedia photo={row.photo} now={now} />
            </div>

            {/* Every platform, always, in the project's fixed order: the eye
                learns the column once instead of re-reading each card. */}
            <div className="flex items-center gap-2 px-1.5 pb-1">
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
