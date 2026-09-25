'use client'

import { format } from 'date-fns'
import { id as localeId } from 'date-fns/locale'
import { AlertTriangle } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import type { AttemptData, UnggahanData } from './new-unggahan-dialog'

/** Stage names, mirroring lib/publication-stages.ts — 'cart' only on legacy rows. */
const KIND_LABELS: Record<string, string> = {
  main: 'Postingan Utama',
  comment: 'Komentar',
  cart: 'Keranjang Produk',
}

/** Failure codes the dispatch path writes; anything else shows its raw value. */
const CODE_LABELS: Record<string, string> = {
  dispatch_failed: 'Gagal mengirim',
  uncertain_dispatch: 'Status tidak pasti',
  provider_failed: 'Ditolak mesin posting',
}

function formatFailedAt(iso: string): string {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? iso : format(at, "d MMM yyyy, HH:mm", { locale: localeId })
}

/**
 * The failures an automatic publication went through, newest first.
 *
 * Reads `unggahan.failedAttempts`, which is already joined into the /uploaded
 * list response. No fetch of its own: the count is a few rows at most, and a
 * dialog that re-queries would show a different history than the badge that
 * opened it if anything were recorded in between.
 */
export function AttemptHistoryDialog({
  unggahan,
  open,
  onOpenChange,
}: {
  unggahan: UnggahanData | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  if (!unggahan) return null
  const attempts = unggahan.failedAttempts ?? []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Riwayat Gagal</DialogTitle>
          <DialogDescription>
            {unggahan.contentCode ?? unggahan.itemName} · {attempts.length > 0
              ? `${attempts.length} percobaan otomatis gagal sebelum publikasi ini berhasil`
              : 'tidak ada percobaan otomatis yang gagal'}
          </DialogDescription>
        </DialogHeader>

        {attempts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Publikasi ini tidak pernah gagal secara otomatis. Baris yang dicatat manual memang tidak punya percobaan otomatis sama sekali.
          </p>
        ) : (
          <ul className="space-y-2">
            {attempts.map((attempt, index) => (
              <li
                key={`${attempt.failedAt}-${attempt.attemptNumber}-${index}`}
                className="flex items-start gap-3 rounded-lg border p-3"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">
                      Percobaan ke-{attempt.attemptNumber}
                    </span>
                    <Badge variant="outline">{KIND_LABELS[attempt.kind] ?? attempt.kind}</Badge>
                    <span className="text-xs text-muted-foreground">
                      {formatFailedAt(attempt.failedAt)}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {CODE_LABELS[attempt.failureCode ?? ''] ?? attempt.failureCode ?? 'Gagal'}
                    {attempt.failureMessage ? `: ${attempt.failureMessage}` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
