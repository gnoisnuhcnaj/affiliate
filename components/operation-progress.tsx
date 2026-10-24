'use client'

import { Progress } from '@/components/ui/progress'
import { Spinner } from '@/components/ui/spinner'

export interface TransferProgress { loadedBytes: number; totalBytes?: number }
export function transferPercent(bytes?: TransferProgress): number | undefined {
  if (!bytes || !Number.isFinite(bytes.loadedBytes) || bytes.loadedBytes < 0 || !bytes.totalBytes || !Number.isFinite(bytes.totalBytes) || bytes.totalBytes <= 0 || bytes.loadedBytes > bytes.totalBytes) return undefined
  return Math.floor(bytes.loadedBytes / bytes.totalBytes * 100)
}
export function OperationProgress({ label, bytes, percent }: { label: string; bytes?: TransferProgress; percent?: number }) {
  const measured = bytes ? transferPercent(bytes) : percent !== undefined && Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.floor(percent))) : undefined
  return <div role="status" aria-live="polite" className="flex w-full min-w-0 flex-col gap-2"><div className="flex items-center justify-between gap-3 text-sm"><span className="flex min-w-0 items-center gap-2">{measured === undefined && <Spinner className="size-4 shrink-0" />}{label}</span>{measured !== undefined && <span className="shrink-0 tabular-nums text-muted-foreground">{measured}%</span>}</div>{measured !== undefined && <Progress value={measured} aria-label={label} />}{bytes && <p className="text-xs tabular-nums text-muted-foreground">{(bytes.loadedBytes / 1048576).toFixed(1)} MB{bytes.totalBytes ? ` dari ${(bytes.totalBytes / 1048576).toFixed(1)} MB` : ''}</p>}</div>
}
