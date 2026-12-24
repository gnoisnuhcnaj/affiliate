'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircleIcon, CalendarClockIcon, ExternalLinkIcon, HistoryIcon, RefreshCwIcon, SmartphoneIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertAction, AlertDescription } from '@/components/reui/alert'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AUTO_SCHEDULE_CANCEL_API, AUTO_SCHEDULE_MOBILE_TIMELINE_API } from '@/lib/api-paths'
import { encodedMediaKey } from '@/lib/media-object-key'
import type {
  MobileScheduleTimelineResponse,
  MobileTimelineUpcomingItem,
} from '@/lib/mobile-schedule-control'
import { logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'
import { cn } from '@/lib/utils'
import { formatWibStamp } from '@/lib/wib-time'

function outcomeBadge(outcome: string): {
  label: string
  variant: 'success-light' | 'warning-light' | 'destructive-light' | 'info-light'
} {
  if (outcome === 'published') return { label: 'Terbit', variant: 'success-light' }
  if (outcome === 'cart_attached') return { label: 'Keranjang Terpasang', variant: 'success-light' }
  if (outcome === 'comment_posted') return { label: 'Komentar Terkirim', variant: 'success-light' }
  if (outcome === 'uncertain') return { label: 'Perlu Cek HP', variant: 'warning-light' }
  if (outcome === 'missed') return { label: 'Terlewat', variant: 'warning-light' }
  return { label: 'Gagal', variant: 'destructive-light' }
}

function formatDuration(durationMs: number | null): string | null {
  if (durationMs === null || !Number.isFinite(durationMs)) return null
  const secs = Math.max(1, Math.round(durationMs / 1000))
  if (secs < 60) return `${secs} dtk`
  const mins = Math.floor(secs / 60)
  const rem = secs % 60
  return rem > 0 ? `${mins} mnt ${rem} dtk` : `${mins} mnt`
}

/**
 * Inline panel displaying upcoming scheduled HP jobs (content uploads + delayed TikTok cart)
 * alongside the append-only HP execution audit history (`mobile_device_execution_logs`).
 */
export function MobileScheduleTimelinePanel({
  canEdit = false,
  onChanged,
  active = true,
}: {
  canEdit?: boolean
  onChanged?: () => void
  active?: boolean
}) {
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [data, setData] = useState<MobileScheduleTimelineResponse | null>(null)
  const [deviceFilter, setDeviceFilter] = useState<string>('all')
  const [cancelTarget, setCancelTarget] = useState<MobileTimelineUpcomingItem | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const res = await fetch(AUTO_SCHEDULE_MOBILE_TIMELINE_API, { cache: 'no-store' })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        setLoadError(body?.error ?? 'Gagal memuat jadwal & riwayat eksekusi HP.')
        return
      }
      const payload = (await res.json()) as MobileScheduleTimelineResponse
      setData(payload)
      setLoadError(null)
    } catch {
      setLoadError('Gagal memuat jadwal & riwayat eksekusi HP. Periksa koneksi lalu coba lagi.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    void load()
  }, [active, load])

  const upcoming = useMemo(() => {
    const items = data?.upcoming ?? []
    if (deviceFilter === 'all') return items
    return items.filter((item) => item.deviceId === deviceFilter)
  }, [data, deviceFilter])

  const history = useMemo(() => {
    const items = data?.history ?? []
    if (deviceFilter === 'all') return items
    return items.filter((item) => item.deviceId === deviceFilter)
  }, [data, deviceFilter])

  const confirmCancel = async () => {
    if (!cancelTarget) return
    const target = cancelTarget
    setCancelTarget(null)
    setBusyId(target.id)
    try {
      const payload =
        target.jobKind === 'tiktok_cart'
          ? { cartJobId: target.id }
          : {
              queueId: target.queueId,
              ...(target.jobKind === 'mobile_comment' ? { kind: 'comment' } : {}),
            }
      const res = await fetch(AUTO_SCHEDULE_CANCEL_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(body?.error ?? 'Gagal membatalkan jadwal HP')
        return
      }
      toast.success('Jadwal HP dibatalkan.')
      await load()
      onChanged?.()
    } catch {
      toast.error('Gagal membatalkan jadwal HP')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
            <Select value={deviceFilter} onValueChange={setDeviceFilter}>
              <SelectTrigger className="w-[220px]">
                <SelectValue placeholder="Filter HP" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua HP ({data?.devices.length ?? 0})</SelectItem>
                {(data?.devices ?? []).map((device) => (
                  <SelectItem key={device.id} value={device.id}>
                    {device.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => void load()}
            >
              <RefreshCwIcon className={cn('size-3.5', loading && 'animate-spin')} aria-hidden="true" />
              Segarkan
            </Button>
          </div>

          {loadError && (
            <Alert variant="destructive">
              <AlertCircleIcon aria-hidden="true" />
              <AlertDescription>{loadError}</AlertDescription>
              <AlertAction>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={loading}
                  onClick={() => void load()}
                >
                  Coba lagi
                </Button>
              </AlertAction>
            </Alert>
          )}

          {loading && !data ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : !data ? null : (
            <Tabs defaultValue="upcoming" className="flex flex-1 flex-col gap-3">
              <TabsList className="grid w-full max-w-md grid-cols-2">
                <TabsTrigger value="upcoming" className="gap-1.5">
                  <CalendarClockIcon className="size-3.5" aria-hidden="true" />
                  Jadwal Antre ({upcoming.length})
                </TabsTrigger>
                <TabsTrigger value="history" className="gap-1.5">
                  <HistoryIcon className="size-3.5" aria-hidden="true" />
                  Riwayat Eksekusi ({history.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="upcoming" className="flex flex-col gap-2.5">
                {upcoming.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                    Belum ada jadwal aktif pada HP yang dipilih.
                  </p>
                ) : (
                  upcoming.map((item) => {
                    const logo = platformLogo(item.platform)
                    const isBusy = busyId === item.id
                    return (
                      <div
                        key={`${item.jobKind}-${item.id}`}
                        className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 text-sm"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            {logo && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={logo}
                                alt={item.platform}
                                className={cn(
                                  'size-4 shrink-0 object-contain',
                                  logoInvertsOnDark(item.platform) && 'dark:invert',
                                )}
                              />
                            )}
                            <span className="truncate font-medium">
                              {item.contentCode ?? item.contentId}
                            </span>
                            <span className="truncate text-xs text-muted-foreground">
                              @{item.accountUsername}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Badge
                              variant={item.jobKind === 'tiktok_cart' ? 'secondary' : 'outline'}
                              size="xs"
                            >
                              {item.jobKind === 'tiktok_cart'
                                ? 'Pasang Keranjang'
                                : item.jobKind === 'mobile_comment'
                                  ? 'Komentar Otomatis'
                                  : 'Upload Konten'}
                            </Badge>
                            {item.status === 'unknown' ? (
                              <Badge variant="warning-light" size="xs">Perlu Cek HP</Badge>
                            ) : item.isExecuting ? (
                              <Badge variant="info-light" size="xs">Sedang Jalan</Badge>
                            ) : (
                              <Badge variant="info-light" size="xs">Terjadwal</Badge>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-foreground tabular-nums">
                              {formatWibStamp(item.scheduledAt)} WIB
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <SmartphoneIcon className="size-3" aria-hidden="true" />
                              {item.deviceName}
                              {item.slotNumber ? ` · Slot ${item.slotNumber}/2` : ''}
                            </span>
                          </div>
                          {canEdit && !item.isExecuting && item.status !== 'unknown' && (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => setCancelTarget(item)}
                            >
                              <XIcon className="size-3" aria-hidden="true" />
                              Batalkan
                            </Button>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </TabsContent>

              <TabsContent value="history" className="flex flex-col gap-2.5">
                {history.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                    Belum ada riwayat eksekusi HP yang tercatat.
                  </p>
                ) : (
                  history.map((item) => {
                    const badge = outcomeBadge(item.outcome)
                    const duration = formatDuration(item.durationMs)
                    const screenshotUrl = item.failureScreenshotKey
                      ? `/api/mobile-upload/screenshots/${encodedMediaKey(item.failureScreenshotKey)}`
                      : null
                    return (
                      <div
                        key={item.id}
                        className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3 text-sm"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium">
                                {item.contentCode ?? item.contentId ?? item.targetId}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                <span className="capitalize">{item.platform}</span> · @{item.accountUsername}
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span className="tabular-nums">{formatWibStamp(item.finishedAt)} WIB</span>
                              <span>
                                {item.deviceName}
                                {item.slotNumber ? ` · Slot ${item.slotNumber}/2` : ''}
                              </span>
                              {duration && <span>· {duration}</span>}
                            </div>
                          </div>
                          <Badge variant={badge.variant} size="xs">
                            {badge.label}
                          </Badge>
                        </div>

                        {item.failureMessage && (
                          <p className="text-xs text-destructive">{item.failureMessage}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          {item.resultUrl && (
                            <a
                              href={item.resultUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2"
                            >
                              Buka postingan
                              <ExternalLinkIcon className="size-3" aria-hidden="true" />
                            </a>
                          )}
                          {screenshotUrl && (
                            <a
                              href={screenshotUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-destructive underline underline-offset-2"
                            >
                              Lihat screenshot layar HP
                              <ExternalLinkIcon className="size-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </TabsContent>
            </Tabs>
          )}

      <AlertDialog
        open={cancelTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setCancelTarget(null)
        }}
      >
        <AlertDialogContent className="z-[60]">
          <AlertDialogHeader>
            <AlertDialogTitle>Batalkan jadwal HP ini?</AlertDialogTitle>
            <AlertDialogDescription>
              {cancelTarget
                ? `Jadwal ${
                    cancelTarget.jobKind === 'tiktok_cart'
                      ? 'Pasang Keranjang'
                      : cancelTarget.jobKind === 'mobile_comment'
                        ? 'Komentar Otomatis'
                        : 'Upload'
                  } ${cancelTarget.contentCode ?? cancelTarget.contentId} (@${cancelTarget.accountUsername}) di ${cancelTarget.deviceName} akan dibatalkan.`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Tidak</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmCancel()}>
              Ya, batalkan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/**
 * Sheet wrapper around `MobileScheduleTimelinePanel` retained for callers that open it in a drawer.
 */
export function MobileScheduleTimelineSheet({
  canEdit = false,
  onChanged,
}: {
  canEdit?: boolean
  onChanged?: () => void
}) {
  const [open, setOpen] = useState(false)

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-1.5">
          <CalendarClockIcon className="size-4" aria-hidden="true" />
          <span>Jadwal &amp; Riwayat HP</span>
        </Button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-4 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Jadwal &amp; Riwayat Eksekusi HP</SheetTitle>
          <SheetDescription>
            Pantau semua antrean upload &amp; pasang keranjang per HP kantor beserta riwayat eksekusi terbaru (WIB).
          </SheetDescription>
        </SheetHeader>
        <MobileScheduleTimelinePanel canEdit={canEdit} onChanged={onChanged} active={open} />
      </SheetContent>
    </Sheet>
  )
}
