'use client'

import { useCallback, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  BatteryIcon,
  CalendarRangeIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  LayersIcon,
  PlayIcon,
  RefreshCwIcon,
  SmartphoneIcon,
  SparklesIcon,
  XIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  AUTO_SCHEDULE_CANCEL_API,
  AUTO_SCHEDULE_WEEKLY_PLANNER_API,
} from '@/lib/api-paths'
import {
  WEEKLY_PLANNER_HOURS,
  shiftWibDateKey,
  type MobileWeeklyPlannerResponse,
  type SimulatedBatchItem,
  type SkippedBatchItem,
  type WeeklyPlannerCellItem,
  type WeeklyPlannerHourBlock,
} from '@/lib/mobile-weekly-planner-shared'
import { logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'
import { cn } from '@/lib/utils'
import { formatWibStamp } from '@/lib/wib-time'

const HOUR_LABELS = WEEKLY_PLANNER_HOURS.map((hour) => ({
  hour,
  label: `${String(hour).padStart(2, '0')}:00`,
}))

interface CancelCellTarget {
  item: WeeklyPlannerCellItem
  deviceName: string
  accountUsername: string
}

/**
 * Multi-HP 7-day visual planner (`Jam × HP` grid) + 1-week batch auto-fill
 * scheduler for `/content` (ADR-0083).
 */
export function MobileWeeklyPlannerDialog({
  canEdit = false,
  onChanged,
}: {
  canEdit?: boolean
  onChanged?: () => void
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'grid' | 'batch'>('grid')
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<MobileWeeklyPlannerResponse | null>(null)
  const [weekStart, setWeekStart] = useState<string | null>(null)
  const [selectedDay, setSelectedDay] = useState<string>('')
  const [cancelTarget, setCancelTarget] = useState<CancelCellTarget | null>(null)
  const [busyCancelId, setBusyCancelId] = useState<string | null>(null)

  // Batch planner state
  const [deviceFilter, setDeviceFilter] = useState<string>('all')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [batchStartDate, setBatchStartDate] = useState<string>('')
  const [batchStartHour, setBatchStartHour] = useState<string>('8')
  const [batchEndHour, setBatchEndHour] = useState<string>('22')
  const [maxPerDay, setMaxPerDay] = useState<string>('2')
  const [attempted, setAttempted] = useState(false)
  const [submittingMode, setSubmittingMode] = useState<'preview' | 'commit' | null>(null)
  const [preview, setPreview] = useState<{
    planned: SimulatedBatchItem[]
    skipped: SkippedBatchItem[]
  } | null>(null)

  const load = useCallback(async (targetStartDate?: string | null) => {
    setLoading(true)
    try {
      const query = targetStartDate
        ? `?startDate=${encodeURIComponent(targetStartDate)}`
        : ''
      const res = await fetch(`${AUTO_SCHEDULE_WEEKLY_PLANNER_API}${query}`, {
        cache: 'no-store',
      })
      if (!res.ok) {
        toast.error('Gagal memuat planner mingguan HP')
        return
      }
      const payload = (await res.json()) as MobileWeeklyPlannerResponse
      setData(payload)
      setWeekStart(payload.startDate)
      setSelectedDay((prev) =>
        payload.days.some((d) => d.date === prev) ? prev : (payload.days[0]?.date ?? payload.startDate),
      )
      setBatchStartDate((prev) => prev || payload.startDate)
      const validCandidateIds = new Set(
        payload.candidates.filter((c) => c.ready).map((c) => c.contentId),
      )
      setSelectedIds((prev) => {
        const next = new Set<string>()
        for (const id of prev) {
          if (validCandidateIds.has(id)) next.add(id)
        }
        return next
      })
    } catch {
      toast.error('Gagal memuat planner mingguan HP')
    } finally {
      setLoading(false)
    }
  }, [])

  const activeDay = selectedDay || data?.days[0]?.date || ''

  const blockLookup = useMemo(() => {
    const map = new Map<string, WeeklyPlannerHourBlock>()
    for (const block of data?.blocks ?? []) {
      map.set(`${block.deviceId}:${block.date}:${block.hour}`, block)
    }
    return map
  }, [data])

  const filteredCandidates = useMemo(() => {
    const all = data?.candidates ?? []
    if (deviceFilter === 'all') return all
    return all.filter((c) => c.deviceId === deviceFilter)
  }, [data, deviceFilter])

  const readyFilteredCandidates = useMemo(
    () => filteredCandidates.filter((c) => c.ready),
    [filteredCandidates],
  )

  const toggleCandidate = (contentId: string) => {
    setAttempted(false)
    setPreview(null)
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(contentId)) next.delete(contentId)
      else next.add(contentId)
      return next
    })
  }

  const selectAllReady = () => {
    setAttempted(false)
    setPreview(null)
    setSelectedIds(new Set(readyFilteredCandidates.map((c) => c.contentId)))
  }

  const clearSelection = () => {
    setPreview(null)
    setSelectedIds(new Set())
  }

  const jumpToBatchFromCell = (date: string, hour: number, deviceId: string) => {
    setBatchStartDate(date)
    setBatchStartHour(String(hour))
    if (Number(batchEndHour) <= hour) {
      setBatchEndHour(String(Math.min(22, hour + 4)))
    }
    setDeviceFilter(deviceId)
    setPreview(null)
    setTab('batch')
  }

  const runBatch = async (mode: 'preview' | 'commit') => {
    if (selectedIds.size === 0) {
      setAttempted(true)
      return
    }
    setAttempted(false)
    setSubmittingMode(mode)
    try {
      const res = await fetch(AUTO_SCHEDULE_WEEKLY_PLANNER_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode,
          contentIds: [...selectedIds],
          startDate: batchStartDate || data?.startDate,
          startHour: Number(batchStartHour),
          endHour: Number(batchEndHour),
          maxBlocksPerAccountPerDay: Number(maxPerDay),
        }),
      })
      const body = (await res.json().catch(() => null)) as
        | {
            error?: string
            planned?: SimulatedBatchItem[]
            skipped?: SkippedBatchItem[]
            scheduled?: Array<{ contentId: string; platformCount: number }>
            failed?: Array<{ contentId: string; contentCode: string | null; error: string }>
          }
        | null
      if (!res.ok) {
        toast.error(body?.error ?? 'Gagal memproses batch planner')
        return
      }

      if (mode === 'preview') {
        const planned = body?.planned ?? []
        const skipped = body?.skipped ?? []
        setPreview({ planned, skipped })
        if (planned.length > 0) {
          toast.success(`Simulasi siap: ${planned.length} Content terjadwal ke slot kosong.`)
        } else {
          toast.warning('Tidak ada Content yang dapat dijadwalkan pada rentang jam tersebut.')
        }
        return
      }

      const scheduledCount = body?.scheduled?.length ?? 0
      const failedCount = body?.failed?.length ?? 0
      const skippedCount = body?.skipped?.length ?? 0
      if (scheduledCount > 0) {
        toast.success(
          `${scheduledCount} Content berhasil dijadwalkan ke HP${failedCount > 0 ? ` (${failedCount} gagal)` : ''}${skippedCount > 0 ? ` (${skippedCount} dilewati)` : ''}.`,
        )
      } else {
        toast.error(body?.failed?.[0]?.error ?? 'Belum ada jadwal yang berhasil diterapkan')
      }
      setPreview(null)
      setSelectedIds(new Set())
      await load(weekStart)
      setTab('grid')
      onChanged?.()
      router.refresh()
    } catch {
      toast.error('Gagal memproses batch planner')
    } finally {
      setSubmittingMode(null)
    }
  }

  const confirmCancel = async () => {
    if (!cancelTarget) return
    const target = cancelTarget
    setCancelTarget(null)
    setBusyCancelId(target.item.id)
    try {
      const payload =
        target.item.jobKind === 'tiktok_cart'
          ? { cartJobId: target.item.id }
          : { queueId: target.item.queueId }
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
      await load(weekStart)
      onChanged?.()
      router.refresh()
    } catch {
      toast.error('Gagal membatalkan jadwal HP')
    } finally {
      setBusyCancelId(null)
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen)
          if (nextOpen) {
            setAttempted(false)
            setPreview(null)
            void load(weekStart)
          }
        }}
      >
        <DialogTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="gap-1.5">
            <CalendarRangeIcon className="size-4" aria-hidden="true" />
            <span>Planner Mingguan HP</span>
          </Button>
        </DialogTrigger>
        <DialogContent className="flex max-h-[90vh] flex-col gap-4 overflow-hidden sm:max-w-6xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarRangeIcon className="size-5" aria-hidden="true" />
              Planner Mingguan Multi-HP &amp; Batch Auto-Fill
            </DialogTitle>
            <DialogDescription>
              Lihat peta blok sesi 1 jam per HP (Slot 1 vs Slot 2, WIB) dan isi antrean beberapa Content sekaligus untuk seminggu penuh tanpa bentrok.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading || !weekStart}
                onClick={() => weekStart && void load(shiftWibDateKey(weekStart, -7))}
              >
                <ChevronLeftIcon className="size-4" aria-hidden="true" />
                7 Hari Lalu
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading}
                onClick={() => void load(null)}
              >
                Minggu Ini
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading || !weekStart}
                onClick={() => weekStart && void load(shiftWibDateKey(weekStart, 7))}
              >
                7 Hari Depan
                <ChevronRightIcon className="size-4" aria-hidden="true" />
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" size="sm">
                {data?.devices.length ?? 0} HP terdaftar
              </Badge>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading}
                onClick={() => void load(weekStart)}
              >
                <RefreshCwIcon className={cn('size-3.5', loading && 'animate-spin')} aria-hidden="true" />
                Segarkan
              </Button>
            </div>
          </div>

          {loading && !data ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          ) : (
            <Tabs
              value={tab}
              onValueChange={(next) => setTab(next as 'grid' | 'batch')}
              className="flex min-h-0 flex-1 flex-col gap-3"
            >
              <TabsList className="grid w-full max-w-md grid-cols-2">
                <TabsTrigger value="grid" className="gap-1.5">
                  <SmartphoneIcon className="size-3.5" aria-hidden="true" />
                  Grid Jam × HP (7 Hari)
                </TabsTrigger>
                <TabsTrigger value="batch" className="gap-1.5">
                  <LayersIcon className="size-3.5" aria-hidden="true" />
                  Auto-Fill Seminggu ({data?.candidates.filter((c) => c.ready).length ?? 0} siap)
                </TabsTrigger>
              </TabsList>

              <TabsContent value="grid" className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(data?.days ?? []).map((day) => {
                    const isActive = day.date === activeDay
                    return (
                      <Button
                        key={day.date}
                        type="button"
                        size="sm"
                        variant={isActive ? 'default' : 'outline'}
                        className="h-auto gap-1.5 px-2.5 py-1.5"
                        onClick={() => setSelectedDay(day.date)}
                      >
                        <span>{day.shortLabel}</span>
                        {day.scheduledBlockCount > 0 && (
                          <Badge
                            variant={isActive ? 'secondary' : 'info-light'}
                            size="xs"
                          >
                            {day.scheduledBlockCount} blok
                          </Badge>
                        )}
                      </Button>
                    )
                  })}
                </div>

                {(data?.devices.length ?? 0) === 0 ? (
                  <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                    Belum ada HP kantor yang terhubung. Pasangkan perangkat terlebih dahulu di halaman Accounts → Koneksi perangkat.
                  </p>
                ) : (
                  <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border">
                    <table className="w-full min-w-[640px] border-collapse text-sm">
                      <thead className="sticky top-0 z-10 bg-muted/90 backdrop-blur-sm">
                        <tr className="border-b border-border">
                          <th className="w-24 border-r border-border px-3 py-2 text-left text-xs font-semibold text-muted-foreground">
                            Jam (WIB)
                          </th>
                          {(data?.devices ?? []).map((device) => (
                            <th
                              key={device.id}
                              className="min-w-[220px] border-r border-border px-3 py-2 text-left last:border-r-0"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-semibold">{device.name}</span>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  {device.batteryPercent !== null && (
                                    <span className="inline-flex items-center gap-0.5 text-xs font-normal text-muted-foreground tabular-nums">
                                      <BatteryIcon className="size-3" aria-hidden="true" />
                                      {device.batteryPercent}%
                                    </span>
                                  )}
                                  <Badge
                                    variant={device.live ? 'success-light' : 'outline'}
                                    size="xs"
                                  >
                                    {device.live ? 'Online' : 'Offline'}
                                  </Badge>
                                  {(device.sessionIssuesCount ?? 0) > 0 && (
                                    <Badge variant="destructive-light" size="xs">
                                      {device.sessionIssuesCount} Sesi Bermasalah
                                    </Badge>
                                  )}
                                </div>
                              </div>
                              <div className="mt-1 flex flex-wrap gap-1 text-[11px] font-normal">
                                <Badge variant="info-light" size="xs">
                                  S1: {device.slot1Username ? `@${device.slot1Username}` : 'Kosong'}
                                </Badge>
                                <Badge variant="success-light" size="xs">
                                  S2: {device.slot2Username ? `@${device.slot2Username}` : 'Kosong'}
                                </Badge>
                              </div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {HOUR_LABELS.map(({ hour, label }) => (
                          <tr key={hour} className="border-b border-border last:border-b-0">
                            <td className="border-r border-border bg-muted/30 px-3 py-2 align-top font-mono text-xs font-medium text-muted-foreground tabular-nums">
                              <div>{label}</div>
                              <div className="text-[10px] opacity-70">
                                –{String(hour + 1).padStart(2, '0')}:00
                              </div>
                            </td>
                            {(data?.devices ?? []).map((device) => {
                              const block = blockLookup.get(`${device.id}:${activeDay}:${hour}`)
                              if (!block) {
                                return (
                                  <td
                                    key={`${device.id}-${hour}`}
                                    className="border-r border-border p-1.5 align-top last:border-r-0"
                                  >
                                    <div className="flex min-h-[44px] items-center justify-between rounded-md border border-dashed border-border/60 px-2 py-1 text-xs text-muted-foreground">
                                      <span>Kosong</span>
                                      {canEdit && (
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="xs"
                                          className="h-6 px-1.5 text-[11px]"
                                          onClick={() => jumpToBatchFromCell(activeDay, hour, device.id)}
                                        >
                                          Isi Slot
                                        </Button>
                                      )}
                                    </div>
                                  </td>
                                )
                              }

                              const isSlot2 = block.slotNumber === 2
                              return (
                                <td
                                  key={`${device.id}-${hour}`}
                                  className="border-r border-border p-1.5 align-top last:border-r-0"
                                >
                                  <div
                                    className={cn(
                                      'flex flex-col gap-1.5 rounded-md border p-2',
                                      isSlot2
                                        ? 'border-emerald-500/40 bg-emerald-500/5'
                                        : 'border-primary/40 bg-primary/5',
                                    )}
                                  >
                                    <div className="flex items-center justify-between gap-1.5">
                                      <span className="truncate text-xs font-semibold">
                                        @{block.accountUsername}
                                      </span>
                                      {block.slotNumber && (
                                        <Badge
                                          variant={isSlot2 ? 'success-light' : 'info-light'}
                                          size="xs"
                                        >
                                          Slot {block.slotNumber}/2
                                        </Badge>
                                      )}
                                    </div>
                                    <div className="flex flex-col gap-1">
                                      {block.items.map((item) => {
                                        const logo = platformLogo(item.platform)
                                        const isBusy = busyCancelId === item.id
                                        return (
                                          <div
                                            key={`${item.jobKind}-${item.id}`}
                                            className="flex items-center justify-between gap-1.5 rounded bg-background/80 px-1.5 py-1 text-xs"
                                          >
                                            <div className="flex min-w-0 items-center gap-1.5">
                                              <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                                                {item.wibMinute}
                                              </span>
                                              {logo && (
                                                /* eslint-disable-next-line @next/next/no-img-element */
                                                <img
                                                  src={logo}
                                                  alt={item.platform}
                                                  className={cn(
                                                    'size-3.5 shrink-0 object-contain',
                                                    logoInvertsOnDark(item.platform) && 'dark:invert',
                                                  )}
                                                />
                                              )}
                                              <span className="truncate font-medium">
                                                {item.contentCode ?? item.contentId}
                                              </span>
                                              {item.jobKind === 'tiktok_cart' && (
                                                <Badge variant="secondary" size="xs">
                                                  Keranjang
                                                </Badge>
                                              )}
                                              {item.status === 'unknown' && (
                                                <Badge variant="warning-light" size="xs">
                                                  Cek HP
                                                </Badge>
                                              )}
                                            </div>
                                            {canEdit && !item.isExecuting && item.status !== 'unknown' && (
                                              <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon-xs"
                                                disabled={isBusy}
                                                aria-label={`Batalkan ${item.contentCode ?? item.contentId}`}
                                                onClick={() =>
                                                  setCancelTarget({
                                                    item,
                                                    deviceName: device.name,
                                                    accountUsername: block.accountUsername,
                                                  })
                                                }
                                              >
                                                <XIcon className="size-3" aria-hidden="true" />
                                              </Button>
                                            )}
                                          </div>
                                        )
                                      })}
                                    </div>
                                  </div>
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="batch" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-5">
                  <Field>
                    <FieldLabel>Filter HP</FieldLabel>
                    <Select
                      value={deviceFilter}
                      onValueChange={(v) => {
                        setDeviceFilter(v)
                        setPreview(null)
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Semua HP</SelectItem>
                        {(data?.devices ?? []).map((device) => (
                          <SelectItem key={device.id} value={device.id}>
                            {device.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>

                  <Field>
                    <FieldLabel>Mulai Tanggal (WIB)</FieldLabel>
                    <Select
                      value={batchStartDate || data?.startDate || ''}
                      onValueChange={(v) => {
                        setBatchStartDate(v)
                        setPreview(null)
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Pilih tanggal" />
                      </SelectTrigger>
                      <SelectContent>
                        {(data?.days ?? []).map((day) => (
                          <SelectItem key={day.date} value={day.date}>
                            {day.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>

                  <Field>
                    <FieldLabel>Jam Mulai (WIB)</FieldLabel>
                    <Select
                      value={batchStartHour}
                      onValueChange={(v) => {
                        setBatchStartHour(v)
                        if (Number(batchEndHour) <= Number(v)) {
                          setBatchEndHour(String(Math.min(22, Number(v) + 2)))
                        }
                        setPreview(null)
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {HOUR_LABELS.map(({ hour, label }) => (
                          <SelectItem key={hour} value={String(hour)}>
                            {label} WIB
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>

                  <Field>
                    <FieldLabel>Jam Selesai (WIB)</FieldLabel>
                    <Select
                      value={batchEndHour}
                      onValueChange={(v) => {
                        setBatchEndHour(v)
                        setPreview(null)
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]
                          .filter((h) => h > Number(batchStartHour))
                          .map((h) => (
                            <SelectItem key={h} value={String(h)}>
                              {String(h).padStart(2, '0')}:00 WIB
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </Field>

                  <Field>
                    <FieldLabel>Maks Konten / Akun / Hari</FieldLabel>
                    <Select
                      value={maxPerDay}
                      onValueChange={(v) => {
                        setMaxPerDay(v)
                        setPreview(null)
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">1 blok / hari</SelectItem>
                        <SelectItem value="2">2 blok / hari</SelectItem>
                        <SelectItem value="3">3 blok / hari</SelectItem>
                        <SelectItem value="0">Tanpa batas</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={selectAllReady}
                    >
                      Pilih Semua Siap ({readyFilteredCandidates.length})
                    </Button>
                    {selectedIds.size > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={clearSelection}
                      >
                        Bersihkan ({selectedIds.size})
                      </Button>
                    )}
                  </div>
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={submittingMode !== null}
                        onClick={() => void runBatch('preview')}
                      >
                        <SparklesIcon className="size-3.5" aria-hidden="true" />
                        {submittingMode === 'preview' ? 'Menghitung...' : 'Simulasi Jadwal'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={submittingMode !== null}
                        onClick={() => void runBatch('commit')}
                      >
                        <PlayIcon className="size-3.5" aria-hidden="true" />
                        {submittingMode === 'commit'
                          ? 'Menjadwalkan...'
                          : `Terapkan Batch (${selectedIds.size})`}
                      </Button>
                    </div>
                  )}
                </div>

                {attempted && selectedIds.size === 0 && (
                  <FieldError>Pilih minimal satu Content berstatus Siap terlebih dahulu.</FieldError>
                )}

                {preview && (
                  <div className="flex flex-col gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold">
                        Hasil Simulasi ({preview.planned.length} Content siap masuk jadwal)
                      </span>
                      {preview.skipped.length > 0 && (
                        <Badge variant="warning-light" size="xs">
                          {preview.skipped.length} dilewati
                        </Badge>
                      )}
                    </div>
                    {preview.planned.length > 0 && (
                      <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto">
                        {preview.planned.map((item) => (
                          <div
                            key={item.contentId}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="font-mono font-semibold">
                                {item.contentCode ?? item.contentId}
                              </span>
                              <span className="text-muted-foreground">@{item.accountUsername}</span>
                              <span className="text-muted-foreground">
                                · {item.deviceName}
                                {item.slotNumber ? ` S${item.slotNumber}` : ''}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium tabular-nums">
                                {formatWibStamp(item.blockStartAt)} WIB
                              </span>
                              {item.platforms.map((slot) => {
                                const logo = platformLogo(slot.platform)
                                return (
                                  <Badge key={slot.platform} variant="outline" size="xs" className="gap-1">
                                    {logo && (
                                      /* eslint-disable-next-line @next/next/no-img-element */
                                      <img
                                        src={logo}
                                        alt={slot.platform}
                                        className={cn(
                                          'size-3 object-contain',
                                          logoInvertsOnDark(slot.platform) && 'dark:invert',
                                        )}
                                      />
                                    )}
                                    {slot.platform}
                                  </Badge>
                                )
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {preview.skipped.length > 0 && (
                      <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                        {preview.skipped.map((skip) => (
                          <div key={skip.contentId}>
                            <span className="font-medium text-foreground">
                              {skip.contentCode ?? skip.contentId}:
                            </span>{' '}
                            {skip.reason}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {filteredCandidates.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                    Semua Content pada HP ini sudah terjadwal atau sudah terbit di seluruh platformnya.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {filteredCandidates.map((candidate) => {
                      const checked = selectedIds.has(candidate.contentId)
                      return (
                        <div
                          key={candidate.contentId}
                          className={cn(
                            'flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm',
                            checked ? 'border-primary/50 bg-primary/5' : 'border-border bg-card',
                          )}
                        >
                          <div className="flex min-w-0 items-start gap-2.5">
                            <Checkbox
                              id={`batch-content-${candidate.contentId}`}
                              checked={checked}
                              disabled={!candidate.ready || !canEdit}
                              onCheckedChange={() => toggleCandidate(candidate.contentId)}
                              className="mt-0.5"
                            />
                            <div className="min-w-0">
                              <label
                                htmlFor={`batch-content-${candidate.contentId}`}
                                className="flex flex-wrap items-center gap-1.5 font-medium"
                              >
                                <span className="font-mono">
                                  {candidate.contentCode ?? candidate.contentId}
                                </span>
                                <span className="truncate text-muted-foreground">
                                  · {candidate.label}
                                </span>
                              </label>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                {candidate.accountUsername ? (
                                  <span>@{candidate.accountUsername}</span>
                                ) : (
                                  <span>Tanpa Akun Konten</span>
                                )}
                                {candidate.deviceName && (
                                  <span className="inline-flex items-center gap-1">
                                    <SmartphoneIcon className="size-3" aria-hidden="true" />
                                    {candidate.deviceName}
                                    {candidate.slotNumber ? ` · Slot ${candidate.slotNumber}/2` : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {candidate.ready ? (
                              <>
                                <Badge variant="success-light" size="xs">
                                  Siap ({candidate.pendingPlatforms.length} platform)
                                </Badge>
                                {(candidate.skippedBrokenPlatforms?.length ?? 0) > 0 && (
                                  <Badge
                                    variant="warning-light"
                                    size="xs"
                                    title={candidate.skippedBrokenPlatforms!
                                      .map((item) => item.reason)
                                      .join(' · ')}
                                  >
                                    {candidate.skippedBrokenPlatforms!.length} dilewati
                                  </Badge>
                                )}
                                <div className="flex items-center gap-1">
                                  {candidate.pendingPlatforms.map((platform) => {
                                    const logo = platformLogo(platform)
                                    return logo ? (
                                      /* eslint-disable-next-line @next/next/no-img-element */
                                      <img
                                        key={platform}
                                        src={logo}
                                        alt={platform}
                                        title={platform}
                                        className={cn(
                                          'size-4 object-contain',
                                          logoInvertsOnDark(platform) && 'dark:invert',
                                        )}
                                      />
                                    ) : null
                                  })}
                                </div>
                              </>
                            ) : (
                              <>
                                <Badge variant="warning-light" size="xs">
                                  {candidate.notReadyReason ?? 'Belum siap'}
                                </Badge>
                                <a
                                  href={`/content?item=${encodeURIComponent(candidate.contentId)}`}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-primary underline underline-offset-2"
                                >
                                  Lengkapi
                                  <ExternalLinkIcon className="size-3" aria-hidden="true" />
                                </a>
                              </>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>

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
                ? `Jadwal ${cancelTarget.item.jobKind === 'tiktok_cart' ? 'Pasang Keranjang' : 'Upload'} ${cancelTarget.item.contentCode ?? cancelTarget.item.contentId} (@${cancelTarget.accountUsername}) di ${cancelTarget.deviceName} akan dibatalkan.`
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
    </>
  )
}
