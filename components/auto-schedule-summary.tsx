'use client'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { QUEUE_STATUSES } from '@/lib/auto-schedule'
import { STATUS_LABELS, type BacklogEntry, type QueueRowView } from './auto-schedule-types'

/**
 * The right pane at rest.
 *
 * Deliberately not a blank box: an empty pane beside a list reads as a page that
 * failed to render. It also happens to be the honest place to show a platform
 * where work is piling up.
 *
 * Counts come from the rows already loaded — no extra request, and no historical
 * data this endpoint does not carry.
 */

export function AutoScheduleSummary({
  rows,
  backlog,
  onFillBacklog,
}: {
  rows: QueueRowView[]
  backlog: BacklogEntry[]
  /** Open the fill-in form for one backlog Content. */
  onFillBacklog: (entry: BacklogEntry) => void
}) {
  const counts = QUEUE_STATUSES.map((status) => ({
    status,
    count: rows.filter((r) => r.status === status).length,
  }))

  const byPlatform = new Map<string, number>()
  for (const row of rows) {
    byPlatform.set(row.platform, (byPlatform.get(row.platform) ?? 0) + 1)
  }
  const platforms = [...byPlatform.entries()].sort((a, b) => b[1] - a[1])
  const busiest = platforms[0]?.[1] ?? 0

  return (
    <div className="flex flex-col gap-2">
      {backlog.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{backlog.length} Content belum punya unggahan TikTok</CardTitle>
            <CardDescription>
              Auto Schedule menyalin DARI unggahan TikTok, jadi Content ini belum bisa disalin.
              Yang belum pernah diunggah pun tampak di sini — keduanya tak bisa dibedakan dari
              dalam sistem.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-1">
            {backlog.map((entry) => (
              <div key={entry.contentId} className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs">{entry.contentCode ?? entry.contentId}</span>
                <Button size="sm" variant="outline" onClick={() => onFillBacklog(entry)}>
                  Isi Link TikTok
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Ringkasan antrean</CardTitle>
          <CardDescription>Pilih salah satu Content di kiri untuk melihat rinciannya.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {counts.map(({ status, count }) => (
              <div key={status} className="rounded-xl bg-muted p-3">
                <p className="text-2xl font-semibold tabular-nums">{count}</p>
                <p className="text-xs text-muted-foreground">{STATUS_LABELS[status]}</p>
              </div>
            ))}
          </div>

          {platforms.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">Sebaran per platform</p>
              {platforms.map(([platform, count]) => (
                <div key={platform} className="flex items-center gap-2">
                  <span className="w-20 shrink-0 truncate text-xs">{platform}</span>
                  <Progress
                    value={busiest === 0 ? 0 : (count / busiest) * 100}
                    className="h-2 flex-1"
                  />
                  <span className="w-6 shrink-0 text-right text-xs tabular-nums">{count}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
