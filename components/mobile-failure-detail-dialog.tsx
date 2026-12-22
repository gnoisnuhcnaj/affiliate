'use client'

import { useState } from 'react'
import { CheckCircle2Icon, ExternalLinkIcon, RotateCcwIcon, SmartphoneIcon, SparklesIcon, TriangleAlertIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/reui/alert'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { encodedMediaKey } from '@/lib/media-object-key'
import { logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'
import type { StageKind, StageRecord } from '@/lib/publication-stages'
import { cn } from '@/lib/utils'
import { formatWibStamp } from '@/lib/wib-time'

export interface FailureDetailTarget {
  queueId: string
  contentCode: string | null
  platform: string
  accountUsername: string | null
  deviceName: string | null
  deviceSlotNumber: 1 | 2 | null
  stage: StageRecord
}

/**
 * Displays the cause, metadata, and last Android screen screenshot (when captured)
 * for a failed or uncertain (`unknown`) upload stage.
 */
export function MobileFailureDetailDialog({
  target,
  canEdit,
  onClose,
  onReschedule,
  onSmartReschedule,
  onResolveUnknown,
}: {
  target: FailureDetailTarget | null
  canEdit: boolean
  onClose: () => void
  onReschedule?: (queueId: string, kind?: StageKind) => void
  onSmartReschedule?: (queueId: string, kind?: StageKind) => void
  onResolveUnknown?: (input: {
    queueId: string
    stageKind?: StageKind
    resolution: 'published' | 'reset'
    publishedUrl?: string
  }) => Promise<boolean> | void
}) {
  const [resolvedUrl, setResolvedUrl] = useState('')
  const [urlError, setUrlError] = useState('')
  const [resolving, setResolving] = useState(false)

  if (!target) return null

  const { stage } = target
  const isUnknown = stage.status === 'unknown'
  const isMissed = stage.status === 'failed' && stage.failureCode === 'missed_schedule_window'

  const submitPublishedResolution = async () => {
    if (!onResolveUnknown) return
    const trimmed = resolvedUrl.trim()
    if (!trimmed) {
      setUrlError('Tempel link postingan yang sudah tayang di HP terlebih dahulu.')
      return
    }
    setUrlError('')
    setResolving(true)
    try {
      const ok = await onResolveUnknown({
        queueId: target.queueId,
        stageKind: stage.kind,
        resolution: 'published',
        publishedUrl: trimmed,
      })
      if (ok !== false) {
        setResolvedUrl('')
        onClose()
      }
    } finally {
      setResolving(false)
    }
  }

  const submitResetResolution = async () => {
    if (!onResolveUnknown) return
    setUrlError('')
    setResolving(true)
    try {
      const ok = await onResolveUnknown({
        queueId: target.queueId,
        stageKind: stage.kind,
        resolution: 'reset',
      })
      if (ok !== false) {
        setResolvedUrl('')
        onClose()
      }
    } finally {
      setResolving(false)
    }
  }
  const logo = platformLogo(target.platform)
  const screenshotUrl = stage.failureScreenshotKey
    ? `/api/mobile-upload/screenshots/${encodedMediaKey(stage.failureScreenshotKey)}`
    : null
  const slotNumber = target.deviceSlotNumber ?? stage.deviceSlotNumber ?? null
  const handle = target.accountUsername?.replace(/^@+/, '') ?? null
  const timeStamp = stage.updatedAt ? formatWibStamp(stage.updatedAt) : null
  const rawReason =
    stage.failureMessage?.trim() ||
    (isUnknown
      ? 'Status unggahan belum pasti — periksa langsung di aplikasi HP sebelum mengirim ulang.'
      : 'Unggahan gagal diproses di perangkat HP.')
  const traceMatch = /^(.*?)\s*\[([^\]]+)\]\s*$/.exec(rawReason)
  const reasonText = traceMatch?.[1]?.trim() || rawReason
  const traceSteps = traceMatch?.[2]
    ? traceMatch[2]
        .split('->')
        .map((step) => step.trim())
        .filter(Boolean)
    : []

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="z-[60] max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted/40 p-1">
              {logo ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={logo}
                  alt={target.platform}
                  className={cn(
                    'size-full object-contain',
                    logoInvertsOnDark(target.platform) && 'dark:invert',
                  )}
                />
              ) : (
                <TriangleAlertIcon className="size-4 text-destructive" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-base">
                {isUnknown ? 'Status Unggahan HP Perlu Dicek' : 'Detail Kegagalan Unggah HP'}
              </DialogTitle>
              <DialogDescription className="truncate capitalize">
                {target.platform}
                {target.contentCode ? ` · ${target.contentCode}` : ''}
                {handle ? ` · @${handle}` : ''}
              </DialogDescription>
            </div>
            <Badge variant={isUnknown || isMissed ? 'warning-light' : 'destructive-light'} size="sm">
              {isUnknown ? 'Perlu Cek HP' : isMissed ? 'Terlewat' : 'Gagal Upload'}
            </Badge>
          </div>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {target.deviceName && (
              <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-0.5 text-foreground">
                <SmartphoneIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
                {target.deviceName}
                {slotNumber ? ` · Slot ${slotNumber}/2` : ''}
              </span>
            )}
            {stage.attemptNumber > 0 && <span>Percobaan #{stage.attemptNumber}</span>}
            {timeStamp && timeStamp !== '—' && <span>{timeStamp} WIB</span>}
          </div>

          <Alert variant="destructive">
            <TriangleAlertIcon className="size-4" aria-hidden="true" />
            <AlertTitle>
              {isUnknown
                ? 'Jangan kirim ulang sebelum dicek di HP'
                : 'Penyebab kegagalan — aman dijadwalkan ulang'}
            </AlertTitle>
            <AlertDescription className="flex flex-col gap-1">
              <span>{reasonText}</span>
              {stage.failureCode && (
                <span className="font-mono text-xs opacity-80">Kode: {stage.failureCode}</span>
              )}
            </AlertDescription>
          </Alert>

          {traceSteps.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 p-3">
              <span className="text-xs font-medium text-muted-foreground">
                Jejak langkah eksekusi HP ({traceSteps.length} langkah)
              </span>
              <ol className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] leading-4 text-foreground">
                {traceSteps.map((step, index) => (
                  <li
                    key={`${index}-${step}`}
                    className="inline-flex max-w-full items-center gap-1 rounded border border-border/70 bg-background px-1.5 py-0.5 break-all"
                  >
                    <span className="text-muted-foreground">{index + 1}.</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">Screenshot layar HP terakhir</span>
              {screenshotUrl && (
                <a
                  href={screenshotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary underline underline-offset-2"
                >
                  Buka ukuran penuh
                  <ExternalLinkIcon className="size-3" aria-hidden="true" />
                </a>
              )}
            </div>
            {screenshotUrl ? (
              <div className="flex justify-center overflow-hidden rounded-lg border border-border bg-muted/30 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={screenshotUrl}
                  alt="Screenshot layar HP saat kendala terjadi"
                  className="max-h-[380px] w-auto rounded-md object-contain"
                />
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border bg-muted/20 p-4 text-xs text-muted-foreground">
                Screenshot layar HP tidak tersedia (kendala terjadi sebelum tampilan aplikasi terbuka
                atau koneksi USB terputus).
              </p>
            )}
          </div>

          {canEdit && isUnknown && onResolveUnknown && (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">Selesaikan status Perlu Cek HP</span>
                <span className="text-xs text-muted-foreground">
                  Setelah mengecek langsung di aplikasi HP, pilih apakah postingan ternyata sudah tayang atau belum tayang.
                </span>
              </div>
              <Field data-invalid={urlError ? true : undefined}>
                <FieldLabel htmlFor="resolve-unknown-url">Link postingan (jika sudah tayang)</FieldLabel>
                <Input
                  id="resolve-unknown-url"
                  type="url"
                  value={resolvedUrl}
                  disabled={resolving}
                  aria-invalid={urlError ? true : undefined}
                  placeholder={`https://${target.platform}.com/...`}
                  onChange={(event) => {
                    setResolvedUrl(event.target.value)
                    if (urlError) setUrlError('')
                  }}
                />
                {urlError && <FieldError>{urlError}</FieldError>}
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={resolving}
                  onClick={() => void submitPublishedResolution()}
                >
                  <CheckCircle2Icon className="size-3.5" aria-hidden="true" />
                  Sudah Tayang — Simpan Link
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={resolving}
                  onClick={() => void submitResetResolution()}
                >
                  <RotateCcwIcon className="size-3.5" aria-hidden="true" />
                  Belum Tayang — Reset Jadwal
                </Button>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Tutup
          </Button>
          {canEdit && stage.status === 'failed' && onSmartReschedule && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                const id = target.queueId
                const stageKind = stage.kind
                onClose()
                if (stageKind === 'comment') onSmartReschedule(id, 'comment')
                else onSmartReschedule(id)
              }}
            >
              <SparklesIcon className="size-3.5" aria-hidden="true" />
              Jadwalkan ke Blok Kosong
            </Button>
          )}
          {canEdit && stage.status === 'failed' && onReschedule && (
            <Button
              type="button"
              onClick={() => {
                const id = target.queueId
                const stageKind = stage.kind
                onClose()
                if (stageKind === 'comment') onReschedule(id, 'comment')
                else onReschedule(id)
              }}
            >
              Jadwalkan Ulang
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
