'use client'

import { CircleAlert, CircleCheck, CircleX, Clock, Images } from 'lucide-react'
import { cn } from '@/lib/utils'
import { mediaKindFor, mediaProxyUrl } from '@/lib/photos'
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
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">Belum ada konten di library.</p>
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
      {rows.map((row) => {
        const selected = row.contentId === selectedId
        const isVideo = mediaKindFor(row.previewFilename) === 'video'
        return (
          <button
            key={row.contentId}
            type="button"
            onClick={() => onSelect(row.contentId)}
            aria-current={selected}
            className={cn(
              'flex flex-col gap-1.5 rounded-xl border p-2 text-left transition-colors',
              selected ? 'border-foreground/30 bg-muted' : 'border-transparent hover:bg-muted/50',
            )}
          >
            {row.previewFilename ? (
              isVideo ? (
                // A reel's media lives behind /videos; `preload="metadata"`
                // fetches only the header and the browser paints the first
                // frame as a poster — an <img> would 404 on it.
                <video
                  src={mediaProxyUrl(row.previewFilename)}
                  muted
                  playsInline
                  preload="metadata"
                  aria-label={`Pratinjau ${row.contentCode ?? ''}`}
                  className="aspect-[4/5] w-full rounded-lg bg-black object-cover"
                />
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={mediaProxyUrl(row.previewFilename)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="aspect-[4/5] w-full rounded-lg object-cover"
                />
              )
            ) : (
              <div className="aspect-[4/5] w-full rounded-lg bg-muted-foreground/10" />
            )}

            <div className="flex items-center gap-1.5 px-0.5">
              <span className="truncate font-mono text-xs font-medium">{row.contentCode ?? '—'}</span>
              {row.mediaFilenames.length > 1 && (
                <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground">
                  <Images className="size-3" aria-hidden="true" />
                  {row.mediaFilenames.length}
                </span>
              )}
            </div>

            {/* Every platform, always, in the project's fixed order: the eye
                learns the column once instead of re-reading each card. */}
            <div className="flex items-center gap-2 px-0.5">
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
