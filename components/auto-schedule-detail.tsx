'use client'

import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { mediaProxyUrl } from '@/lib/photos'
import type { QueueContentGroupView } from './auto-schedule-types'

/**
 * The right pane's header once a Content is chosen: how to get back, which
 * Content this is, and its cover.
 *
 * The per-platform cards that used to sit below are gone. Their status and
 * actions now live in the publication accordion, so keeping the cards meant
 * showing the same target twice — and offering two competing ways to post it.
 */

export function AutoScheduleDetail({
  group,
  onBack,
}: {
  group: QueueContentGroupView
  onBack: () => void
}) {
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

      {group.previewFilename && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={mediaProxyUrl(group.previewFilename)}
          alt=""
          className="max-h-64 w-full rounded-xl object-contain"
        />
      )}
    </div>
  )
}
