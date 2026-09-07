'use client'

import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { isApiServable } from '@/lib/auto-schedule'
import { mediaProxyUrl } from '@/lib/photos'
import { STATUS_LABELS, STATUS_VARIANTS, type QueueContentGroupView } from './auto-schedule-types'

/**
 * The right pane once a Content is chosen.
 *
 * Every action lives here, not in the list: the list is navigation, and keeping
 * it that way is what lets it be narrowed without losing function (ADR-0024).
 */

interface Draft {
  caption?: string
  scheduledFor?: string
}

export function AutoScheduleDetail({
  group,
  busy,
  engineConfigured,
  onBack,
  onApprove,
  onChange,
  onReportManual,
}: {
  group: QueueContentGroupView
  busy: boolean
  engineConfigured: boolean
  onBack: () => void
  onApprove: (rowId: string) => void
  onChange: (rowId: string, patch: { caption?: string; scheduledFor?: string }) => void
  onReportManual: (rowId: string) => void
}) {
  // Keyed by Content as well as row: without that, editing one Content's
  // caption and coming back would show the stale draft instead of what was
  // saved. Reset when the group changes, not on every render.
  const [draftsFor, setDraftsFor] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})

  if (draftsFor !== group.contentId) {
    setDraftsFor(group.contentId)
    setDrafts({})
  }

  const draftOf = (rowId: string): Draft => drafts[rowId] ?? {}

  const setDraft = (rowId: string, next: Draft) => setDrafts((d) => ({ ...d, [rowId]: next }))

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

      {group.rows.map((row) => {
        const servable = isApiServable(row.platform)
        const canApprove = (row.status === 'pending' || row.status === 'failed') && servable
        const draft = draftOf(row.id)
        return (
          <Card key={row.id}>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="capitalize">{row.platform}</CardTitle>
                <Badge variant={STATUS_VARIANTS[row.status] ?? 'secondary'}>
                  {STATUS_LABELS[row.status] ?? row.status}
                </Badge>
              </div>
              {row.failureReason && (
                <CardDescription className="text-destructive">{row.failureReason}</CardDescription>
              )}
              {row.publishedUrl && (
                <CardDescription>
                  <a
                    href={row.publishedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate text-primary underline"
                  >
                    {row.publishedUrl}
                  </a>
                </CardDescription>
              )}
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Input
                value={draft.caption ?? row.caption}
                className="h-8 text-sm"
                onChange={(e) => setDraft(row.id, { ...draft, caption: e.target.value })}
                onBlur={() => {
                  if (draft.caption !== undefined && draft.caption !== row.caption) {
                    onChange(row.id, { caption: draft.caption })
                  }
                }}
                aria-label={`Caption ${row.platform}`}
              />
              <Input
                type="date"
                value={draft.scheduledFor ?? row.scheduledFor}
                className="h-8 w-36 text-sm"
                onChange={(e) => setDraft(row.id, { ...draft, scheduledFor: e.target.value })}
                onBlur={() => {
                  if (draft.scheduledFor !== undefined && draft.scheduledFor !== row.scheduledFor) {
                    onChange(row.id, { scheduledFor: draft.scheduledFor })
                  }
                }}
                aria-label={`Tanggal ${row.platform}`}
              />
              <div className="flex flex-wrap gap-2">
                {canApprove && (
                  <Button size="sm" disabled={busy || !engineConfigured} onClick={() => onApprove(row.id)}>
                    Setujui
                  </Button>
                )}
                {/* Open to every platform while waiting, not just to engine-less
                    ones: a Threads row the engine keeps failing needs a way out
                    other than retrying (ADR-0023). */}
                {row.status !== 'progress' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => onReportManual(row.id)}
                  >
                    {row.status === 'completed' ? 'Perbaiki Unggahan' : 'Laporkan Manual'}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
