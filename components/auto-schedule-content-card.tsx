'use client'

import { Badge } from '@/components/ui/badge'
import { mediaProxyUrl } from '@/lib/photos'
import { STATUS_LABELS, STATUS_VARIANTS, type QueueContentGroupView } from './auto-schedule-types'

/**
 * One Content in the queue list.
 *
 * A Content owing two platforms shows two status badges inside ONE card, so it
 * reads as one piece of work rather than two — which is what the old flat table
 * got wrong.
 */

const PANEL_CARD = 'rounded-xl bg-muted p-3'

export function AutoScheduleContentCard({
  group,
  selected,
  onSelect,
}: {
  group: QueueContentGroupView
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected}
      className={`${PANEL_CARD} flex w-full items-center gap-3 text-left transition-colors hover:bg-muted/70 ${
        selected ? 'ring-2 ring-primary' : ''
      }`}
    >
      {group.previewFilename ? (
        // `mediaProxyUrl` rather than a hardcoded /photos path: a reel's media
        // lives behind /videos, and pointing at /photos would 404 every reel.
        //
        // 4:5 — the shape a social cover is actually posted in, so the list
        // previews what will go out instead of a square crop of it.
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={mediaProxyUrl(group.previewFilename)}
          alt=""
          className="aspect-[4/5] w-24 shrink-0 rounded-lg object-cover"
        />
      ) : (
        <div className="aspect-[4/5] w-24 shrink-0 rounded-lg bg-muted-foreground/10" />
      )}

      <div className="min-w-0 flex-1">
        <p className="truncate font-mono text-xs text-muted-foreground">
          {group.contentCode ?? group.contentId}
        </p>
        <div className="mt-1 flex flex-wrap gap-1">
          {group.rows.map((row) => (
            <Badge key={row.id} variant={STATUS_VARIANTS[row.status] ?? 'secondary'}>
              {row.platform} · {STATUS_LABELS[row.status] ?? row.status}
            </Badge>
          ))}
        </div>
      </div>
    </button>
  )
}
