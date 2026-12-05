'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import {
  formatMetricValue,
  metricLabel,
  orderedMetricKeys,
} from '@/lib/metrics-format'
import { formatDateTime } from '@/lib/format'
import { UPLOADED_API } from '@/lib/api-paths'
import type { UploadedData } from './uploaded-form-dialog'

interface Snapshot {
  id: string
  metrics: Record<string, number>
  source: string
  measuredAt: string
}

/** Snapshot history of one unggahan, newest first. */
export function MetricsHistoryDialog({
  unggahan,
  open,
  onOpenChange,
}: {
  unggahan: UploadedData | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [snapshots, setSnapshots] = useState<Snapshot[] | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async (id: string) => {
    setSnapshots(null)
    setFailed(false)
    try {
      const res = await fetch(`${UPLOADED_API}/${id}/metrics-history`)
      if (!res.ok) {
        setFailed(true)
        return
      }
      const data = await res.json()
      setSnapshots((data.snapshots ?? []) as Snapshot[])
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    if (open && unggahan) void load(unggahan.id)
  }, [open, unggahan, load])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Riwayat Metrik</DialogTitle>
          <DialogDescription>
            {unggahan?.itemName} · {unggahan?.accountName}. Snapshot lama tidak pernah ditimpa.
          </DialogDescription>
        </DialogHeader>
        {failed && <p className="text-sm text-destructive">Gagal memuat riwayat metrik.</p>}
        {!failed && snapshots === null && (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        )}
        {snapshots !== null && snapshots.length === 0 && (
          <p className="text-sm text-muted-foreground">Belum ada snapshot metrik untuk unggahan ini.</p>
        )}
        {snapshots !== null && snapshots.length > 0 && (
          <ScrollArea className="max-h-[360px] pr-3">
            <ol className="flex flex-col gap-3">
              {snapshots.map((s) => {
                const keys = orderedMetricKeys(s.metrics)
                return (
                  <li key={s.id} className="rounded-lg border p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{formatDateTime(s.measuredAt)}</span>
                      <Badge variant={s.source === 'agent' ? 'default' : 'outline'}>
                        {s.source === 'agent' ? 'Agent' : 'Manual'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                      {keys.map((key) => (
                        <span key={key}>
                          {metricLabel(key)}:{' '}
                          <span className="font-medium text-foreground">
                            {formatMetricValue(key, s.metrics[key])}
                          </span>
                        </span>
                      ))}
                    </div>
                  </li>
                )
              })}
            </ol>
          </ScrollArea>
        )}
      </DialogContent>
    </Dialog>
  )
}
