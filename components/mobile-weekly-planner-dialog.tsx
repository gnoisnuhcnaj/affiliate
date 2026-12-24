'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertCircleIcon,
  CalendarRangeIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  ExternalLinkIcon,
  LayersIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  SmartphoneIcon,
  SparklesIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertAction, AlertDescription } from '@/components/reui/alert'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { AUTO_SCHEDULE_WEEKLY_PLANNER_API } from '@/lib/api-paths'
import {
  WEEKLY_PLANNER_HOURS,
  formatPlatformDurationWindow,
  shiftWibDateKey,
  type MobileWeeklyPlannerResponse,
  type SimulatedBatchItem,
  type SkippedBatchItem,
  type WeeklyPlannerCandidate,
  type WeeklyPlannerCellItem,
  type WeeklyPlannerHourBlock,
} from '@/lib/mobile-weekly-planner-shared'
import { businessDateToday } from '@/lib/day-window'
import { logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'
import { cn } from '@/lib/utils'
import { formatWibStamp } from '@/lib/wib-time'

const HOUR_LABELS = WEEKLY_PLANNER_HOURS.map((hour) => ({
  hour,
  label: `${String(hour).padStart(2, '0')}:00`,
}))

const PLATFORM_LABELS: Record<string, string> = {
  tiktok: 'TikTok',
  instagram: 'Instagram',
  facebook: 'Facebook',
  shopee: 'Shopee',
  threads: 'Threads',
}

function platformDisplayName(platform: string): string {
  return PLATFORM_LABELS[platform.toLowerCase()] ?? platform
}

/** One Content's platforms may be spread over several phones; match any of them. */
function candidateUsesDevice(candidate: WeeklyPlannerCandidate, deviceId: string): boolean {
  return (
    candidate.deviceId === deviceId ||
    Object.values(candidate.platformDeviceIds ?? {}).includes(deviceId)
  )
}

type StatusBadgeVariant =
  | 'destructive-light'
  | 'warning-light'
  | 'info-light'
  | 'success-light'

interface CalendarItemStatusBadge {
  kind: 'failed' | 'warning' | 'running' | 'completed'
  label: string
  variant: StatusBadgeVariant
}

function resolveCalendarItemStatus(item: WeeklyPlannerCellItem): CalendarItemStatusBadge | null {
  if (item.status === 'failed') {
    return { kind: 'failed', label: 'Gagal', variant: 'destructive-light' }
  }
  if (item.status === 'unknown') {
    return { kind: 'warning', label: 'Cek HP', variant: 'warning-light' }
  }
  if (item.status === 'missed') {
    return { kind: 'warning', label: 'Terlewat', variant: 'warning-light' }
  }
  if (item.isExecuting || item.status === 'running' || item.status === 'submitting') {
    return { kind: 'running', label: 'Proses', variant: 'info-light' }
  }
  if (item.status === 'completed') {
    const label =
      item.jobKind === 'tiktok_cart'
        ? 'Terpasang'
        : item.jobKind === 'mobile_comment'
          ? 'Terkirim'
          : 'Terbit'
    return { kind: 'completed', label, variant: 'success-light' }
  }
  return null
}

function resolveCalendarBlockStatus(items: readonly WeeklyPlannerCellItem[]): {
  label: string | null
  variant: StatusBadgeVariant | null
  borderClass: string
  isRunning: boolean
} {
  let failedCount = 0
  let warningCount = 0
  let runningCount = 0
  let completedCount = 0

  for (const item of items) {
    const resolved = resolveCalendarItemStatus(item)
    if (!resolved) continue
    if (resolved.kind === 'failed') failedCount += 1
    else if (resolved.kind === 'warning') warningCount += 1
    else if (resolved.kind === 'running') runningCount += 1
    else if (resolved.kind === 'completed') completedCount += 1
  }

  if (failedCount > 0) {
    return {
      label: failedCount > 1 ? `${failedCount} Gagal` : 'Gagal',
      variant: 'destructive-light',
      borderClass: 'border-destructive/50',
      isRunning: false,
    }
  }
  if (warningCount > 0) {
    return {
      label: 'Cek HP',
      variant: 'warning-light',
      borderClass: 'border-amber-500/60',
      isRunning: false,
    }
  }
  if (runningCount > 0) {
    return {
      label: 'Proses',
      variant: 'info-light',
      borderClass: 'border-blue-500/50',
      isRunning: true,
    }
  }
  if (items.length > 0 && completedCount === items.length) {
    return {
      label: 'Selesai',
      variant: 'success-light',
      borderClass: 'border-emerald-500/50',
      isRunning: false,
    }
  }
  if (completedCount > 0) {
    return {
      label: `${completedCount}/${items.length}`,
      variant: 'success-light',
      borderClass: 'border-border',
      isRunning: false,
    }
  }
  return {
    label: null,
    variant: null,
    borderClass: 'border-border',
    isRunning: false,
  }
}

/**
 * Inline multi-HP 7-day visual planner + 1-week batch auto-fill scheduler (ADR-0083).
 * Shared by the `/content` Kalender tab and the legacy dialog wrapper.
 */
export function MobileWeeklyPlannerPanel({
  canEdit = false,
  onChanged,
  onOpenContent,
  active = true,
  inline = false,
}: {
  canEdit?: boolean
  onChanged?: () => void
  onOpenContent?: (contentId: string) => void
  active?: boolean
  inline?: boolean
}) {
  const router = useRouter()
  const [batchOpen, setBatchOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [data, setData] = useState<MobileWeeklyPlannerResponse | null>(null)
  const [weekStart, setWeekStart] = useState<string | null>(null)
  const weekStartRef = useRef<string | null>(null)
  const lastRequestedWeekRef = useRef<string | null>(null)
  const [gridDeviceFilter, setGridDeviceFilter] = useState<string>('all')
  /** Keys (`date:hour:account`) of calendar blocks currently expanded to show per-platform detail. */
  const [expandedBlocks, setExpandedBlocks] = useState<Set<string>>(() => new Set())

  // Batch planner state
  const [deviceFilter, setDeviceFilter] = useState<string>('all')
  const deviceFilterRef = useRef<string>('all')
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
    lastRequestedWeekRef.current = targetStartDate ?? null
    setLoading(true)
    setLoadError(null)
    try {
      const query = targetStartDate
        ? `?startDate=${encodeURIComponent(targetStartDate)}`
        : ''
      const res = await fetch(`${AUTO_SCHEDULE_WEEKLY_PLANNER_API}${query}`, {
        cache: 'no-store',
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        const msg = body?.error ?? 'Gagal memuat planner mingguan HP. Silakan coba lagi.'
        setLoadError(msg)
        toast.error(msg)
        return
      }
      const payload = (await res.json()) as MobileWeeklyPlannerResponse
      setData(payload)
      setLoadError(null)
      setWeekStart(payload.startDate)
      weekStartRef.current = payload.startDate
      // Keep batchStartDate inside the currently displayed 7-day window so
      // navigating to "7 Hari Depan" never leaves a stale previous-week date.
      const validDaySet = new Set(payload.days.map((d) => d.date))
      setBatchStartDate((prev) => (prev && validDaySet.has(prev) ? prev : payload.startDate))
      const activeDeviceFilter = deviceFilterRef.current
      const validCandidateIds = new Set(
        payload.candidates
          .filter(
            (c) =>
              c.ready && (activeDeviceFilter === 'all' || candidateUsesDevice(c, activeDeviceFilter)),
          )
          .map((c) => c.contentId),
      )
      setSelectedIds((prev) => {
        const next = new Set<string>()
        for (const id of prev) {
          if (validCandidateIds.has(id)) next.add(id)
        }
        return next
      })
    } catch {
      const msg = 'Gagal memuat planner mingguan HP. Periksa koneksi lalu coba lagi.'
      setLoadError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    setAttempted(false)
    setPreview(null)
    void load(weekStartRef.current)
  }, [active, load])

  const todayWibKey = useMemo(() => businessDateToday(new Date()), [])

  const blocksByDateHour = useMemo(() => {
    const map = new Map<string, WeeklyPlannerHourBlock[]>()
    for (const block of data?.blocks ?? []) {
      const visibleItems =
        gridDeviceFilter === 'all'
          ? block.items
          : block.items.filter((item) => item.deviceId === gridDeviceFilter)
      if (visibleItems.length === 0) continue
      const key = `${block.date}:${block.hour}`
      const list = map.get(key) ?? []
      list.push(visibleItems.length === block.items.length ? block : { ...block, items: visibleItems })
      map.set(key, list)
    }
    return map
  }, [data, gridDeviceFilter])

  const blockCountByDate = useMemo(() => {
    const counts = new Map<string, number>()
    for (const [key, list] of blocksByDateHour.entries()) {
      const date = key.split(':')[0] ?? ''
      counts.set(date, (counts.get(date) ?? 0) + list.length)
    }
    return counts
  }, [blocksByDateHour])

  // Render the default 08:00-21:00 grid plus any off-hour rows that hold
  // manual/cart blocks so day-header block badges always match visible cells.
  const visibleHourRows = useMemo(() => {
    const hours = new Set<number>(WEEKLY_PLANNER_HOURS)
    for (const key of blocksByDateHour.keys()) {
      const hourPart = Number(key.split(':')[1])
      if (Number.isInteger(hourPart) && hourPart >= 0 && hourPart <= 23) {
        hours.add(hourPart)
      }
    }
    return [...hours]
      .sort((a, b) => a - b)
      .map((hour) => ({
        hour,
        label: `${String(hour).padStart(2, '0')}:00`,
      }))
  }, [blocksByDateHour])

  const totalReadyCandidatesCount = useMemo(
    () => (data?.candidates ?? []).filter((c) => c.ready).length,
    [data],
  )

  const allVisibleBlockKeys = useMemo(() => {
    const keys: string[] = []
    for (const list of blocksByDateHour.values()) {
      for (const block of list) {
        keys.push(`${block.date}:${block.hour}:${block.accountUsername}`)
      }
    }
    return keys
  }, [blocksByDateHour])

  const allBlocksExpanded =
    allVisibleBlockKeys.length > 0 && allVisibleBlockKeys.every((key) => expandedBlocks.has(key))

  const toggleBlockExpanded = (blockKey: string) => {
    setExpandedBlocks((prev) => {
      const next = new Set(prev)
      if (next.has(blockKey)) next.delete(blockKey)
      else next.add(blockKey)
      return next
    })
  }

  const toggleAllBlocksExpanded = () => {
    if (allBlocksExpanded) {
      setExpandedBlocks(new Set())
    } else {
      setExpandedBlocks(new Set(allVisibleBlockKeys))
    }
  }

  const filteredCandidates = useMemo(() => {
    const all = data?.candidates ?? []
    if (deviceFilter === 'all') return all
    return all.filter((c) => candidateUsesDevice(c, deviceFilter))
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

  const handleDeviceFilterChange = (nextDevice: string) => {
    setDeviceFilter(nextDevice)
    deviceFilterRef.current = nextDevice
    setPreview(null)
    if (nextDevice !== 'all') {
      const visibleIds = new Set(
        (data?.candidates ?? [])
          .filter((c) => c.ready && candidateUsesDevice(c, nextDevice))
          .map((c) => c.contentId),
      )
      setSelectedIds((prev) => {
        const next = new Set<string>()
        for (const id of prev) {
          if (visibleIds.has(id)) next.add(id)
        }
        return next.size === prev.size ? prev : next
      })
    }
  }

  const jumpToBatchFromCell = (date: string, hour: number, deviceId?: string) => {
    const clampedHour = Math.min(21, Math.max(8, hour))
    setBatchStartDate(date)
    setBatchStartHour(String(clampedHour))
    if (Number(batchEndHour) <= clampedHour) {
      setBatchEndHour(String(Math.min(22, clampedHour + 4)))
    }
    handleDeviceFilterChange(deviceId && deviceId !== 'all' ? deviceId : 'all')
    setBatchOpen(true)
  }

  const runBatch = async (mode: 'preview' | 'commit') => {
    if (selectedIds.size === 0) {
      setAttempted(true)
      return
    }
    setAttempted(false)
    setSubmittingMode(mode)
    try {
      const validStartDate =
        batchStartDate && (data?.days ?? []).some((d) => d.date === batchStartDate)
          ? batchStartDate
          : data?.startDate
      const res = await fetch(AUTO_SCHEDULE_WEEKLY_PLANNER_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode,
          contentIds: [...selectedIds],
          startDate: validStartDate,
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
      setBatchOpen(false)
      onChanged?.()
      router.refresh()
    } catch {
      toast.error('Gagal memproses batch planner')
    } finally {
      setSubmittingMode(null)
    }
  }

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-4', inline && 'min-h-fit')}>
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
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (data?.devices.length ?? 0) > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => {
                    setAttempted(false)
                    setPreview(null)
                    setBatchOpen(true)
                  }}
                >
                  <LayersIcon className="size-3.5" aria-hidden="true" />
                  <span>Auto-Fill</span>
                  {totalReadyCandidatesCount > 0 && (
                    <Badge variant="secondary" size="xs">
                      {totalReadyCandidatesCount}
                    </Badge>
                  )}
                </Button>
              )}
              {allVisibleBlockKeys.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={toggleAllBlocksExpanded}
                >
                  {allBlocksExpanded ? 'Ringkas Semua' : 'Detail Semua'}
                </Button>
              )}
              {(data?.devices.length ?? 0) > 0 && (
                <Select value={gridDeviceFilter} onValueChange={setGridDeviceFilter}>
                  <SelectTrigger className="h-8 w-[190px] text-xs">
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
              )}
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
                  onClick={() => void load(lastRequestedWeekRef.current)}
                >
                  Coba lagi
                </Button>
              </AlertAction>
            </Alert>
          )}

          {loading && !data ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          ) : !data ? null : data.devices.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              Belum ada HP kantor yang terhubung. Pasangkan perangkat terlebih dahulu di halaman Accounts → Koneksi perangkat.
            </p>
          ) : (
            <div className={cn('min-h-0 flex-1 overflow-auto rounded-lg border border-border', inline && 'max-h-[74vh]')}>
              <table className="w-full min-w-[1780px] border-collapse text-sm">
                <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur-sm">
                  <tr className="border-b border-border">
                    <th className="sticky left-0 z-30 w-16 border-r border-border bg-muted px-2.5 py-2.5 text-left text-xs font-semibold text-muted-foreground">
                      Jam
                    </th>
                    {(data?.days ?? []).map((day) => {
                      const isToday = day.date === todayWibKey
                      const count = blockCountByDate.get(day.date) ?? 0
                      return (
                        <th
                          key={day.date}
                          className={cn(
                            'min-w-[244px] border-r border-border px-3 py-2.5 text-left last:border-r-0',
                            isToday && 'bg-primary/5',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={cn(
                                'text-xs font-semibold',
                                isToday ? 'text-foreground' : 'text-foreground/85',
                              )}
                            >
                              {day.shortLabel}
                            </span>
                            {count > 0 && (
                              <Badge variant={isToday ? 'default' : 'outline'} size="xs">
                                {count} blok
                              </Badge>
                            )}
                          </div>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {visibleHourRows.map(({ hour, label }) => {
                    const isStandardBatchHour = hour >= 8 && hour <= 21
                    return (
                    <tr key={hour} className="border-b border-border last:border-b-0">
                      <td className="sticky left-0 z-10 border-r border-border bg-background/95 px-2.5 py-2 align-top font-mono text-xs font-medium text-muted-foreground tabular-nums backdrop-blur-xs">
                        {label}
                      </td>
                            {(data?.days ?? []).map((day) => {
                              const isToday = day.date === todayWibKey
                              const cellBlocks = blocksByDateHour.get(`${day.date}:${hour}`) ?? []
                              if (cellBlocks.length === 0) {
                                return (
                                  <td
                                    key={`${day.date}-${hour}`}
                                    className={cn(
                                      'group/cell border-r border-border p-1.5 align-top last:border-r-0',
                                      isToday && 'bg-primary/[0.02]',
                                    )}
                                  >
                                    <div className="flex min-h-[42px] items-center justify-end">
                                      {canEdit && isStandardBatchHour && (
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="xs"
                                          className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground opacity-0 transition-opacity group-hover/cell:opacity-100 focus-visible:opacity-100"
                                          onClick={() =>
                                            jumpToBatchFromCell(day.date, hour, gridDeviceFilter)
                                          }
                                        >
                                          <PlusIcon className="size-3" aria-hidden="true" />
                                          Isi
                                        </Button>
                                      )}
                                    </div>
                                  </td>
                                )
                              }

                              return (
                                <td
                                  key={`${day.date}-${hour}`}
                                  className={cn(
                                    'border-r border-border p-1.5 align-top last:border-r-0',
                                    isToday && 'bg-primary/[0.02]',
                                  )}
                                >
                                  <div className="flex flex-col gap-1.5">
                                    {cellBlocks.map((block) => {
                                      const blockKey = `${block.date}:${block.hour}:${block.accountUsername}`
                                      const isExpanded = expandedBlocks.has(blockKey)
                                      const blockStatus = resolveCalendarBlockStatus(block.items)
                                      const uniqueCodes = [
                                        ...new Set(
                                          block.items
                                            .map((it) => it.contentCode)
                                            .filter((code): code is string => Boolean(code)),
                                        ),
                                      ]
                                      const codeLabel =
                                        uniqueCodes.length > 0
                                          ? uniqueCodes.join(', ')
                                          : (block.items[0]?.contentId ?? '—')
                                      const firstStart = block.items[0]?.wibMinute ?? ''
                                      const lastEnd = block.items[block.items.length - 1]?.wibEndMinute ?? ''
                                      const blockRange = firstStart && lastEnd ? `${firstStart}–${lastEnd}` : ''
                                      const uniquePlatforms = [...new Set(block.items.map((it) => it.platform))]

                                      return (
                                        <div
                                          key={blockKey}
                                          className={cn(
                                            'flex flex-col rounded-lg border bg-card text-xs shadow-2xs transition-colors',
                                            blockStatus.borderClass,
                                          )}
                                        >
                                          <button
                                            type="button"
                                            aria-expanded={isExpanded}
                                            onClick={() => toggleBlockExpanded(blockKey)}
                                            className={cn(
                                              'flex w-full cursor-pointer flex-col gap-1 rounded-lg p-2 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                              isExpanded && 'rounded-b-none border-b border-border/60',
                                            )}
                                          >
                                            <div className="flex items-center justify-between gap-2">
                                              <div className="flex min-w-0 items-baseline gap-1.5">
                                                <span className="shrink-0 font-mono text-sm font-semibold tracking-tight text-foreground">
                                                  {codeLabel}
                                                </span>
                                                <span className="truncate text-xs text-muted-foreground">
                                                  @{block.accountUsername}
                                                </span>
                                              </div>
                                              {blockStatus.label && blockStatus.variant && (
                                                <Badge variant={blockStatus.variant} size="xs" className="shrink-0 gap-1">
                                                  {blockStatus.isRunning && (
                                                    <span
                                                      aria-hidden="true"
                                                      className="size-1.5 animate-pulse rounded-full bg-current"
                                                    />
                                                  )}
                                                  {blockStatus.label}
                                                </Badge>
                                              )}
                                            </div>

                                            {!isExpanded && (
                                              <div className="flex items-center justify-between gap-1.5 pt-0.5">
                                                <div className="flex min-w-0 items-center gap-1.5">
                                                  <div className="flex items-center gap-1">
                                                    {uniquePlatforms.map((platform) => {
                                                      const logo = platformLogo(platform)
                                                      return logo ? (
                                                        /* eslint-disable-next-line @next/next/no-img-element */
                                                        <img
                                                          key={platform}
                                                          src={logo}
                                                          alt={platformDisplayName(platform)}
                                                          title={platformDisplayName(platform)}
                                                          className={cn(
                                                            'size-3.5 shrink-0 object-contain',
                                                            logoInvertsOnDark(platform) && 'dark:invert',
                                                          )}
                                                        />
                                                      ) : null
                                                    })}
                                                  </div>
                                                  {blockRange && (
                                                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                                      {blockRange}
                                                    </span>
                                                  )}
                                                </div>
                                                <ChevronDownIcon
                                                  className="size-3.5 shrink-0 text-muted-foreground"
                                                  aria-hidden="true"
                                                />
                                              </div>
                                            )}
                                          </button>

                                          {isExpanded && (
                                            <div className="flex flex-col gap-1.5 p-2 pt-1.5">
                                              {block.items.map((item) => {
                                                const logo = platformLogo(item.platform)
                                                const durationRange = `${item.wibMinute}–${item.wibEndMinute}`
                                                const itemStatus = resolveCalendarItemStatus(item)
                                                const kindSuffix =
                                                  item.jobKind === 'tiktok_cart'
                                                    ? 'Keranjang'
                                                    : item.jobKind === 'mobile_comment'
                                                      ? 'Komentar'
                                                      : null
                                                return (
                                                  <div
                                                    key={`${item.jobKind}-${item.id}`}
                                                    className="flex flex-col gap-0.5 rounded-md bg-muted/40 px-2 py-1"
                                                  >
                                                    <div className="flex items-center justify-between gap-1.5">
                                                      <div className="flex min-w-0 items-center gap-1.5">
                                                        {logo && (
                                                          /* eslint-disable-next-line @next/next/no-img-element */
                                                          <img
                                                            src={logo}
                                                            alt={platformDisplayName(item.platform)}
                                                            title={platformDisplayName(item.platform)}
                                                            className={cn(
                                                              'size-3.5 shrink-0 object-contain',
                                                              logoInvertsOnDark(item.platform) && 'dark:invert',
                                                            )}
                                                          />
                                                        )}
                                                        <span className="truncate font-medium text-foreground">
                                                          {platformDisplayName(item.platform)}
                                                        </span>
                                                        {kindSuffix && (
                                                          <span className="shrink-0 text-[10px] text-muted-foreground">
                                                            · {kindSuffix}
                                                          </span>
                                                        )}
                                                      </div>
                                                      <span className="shrink-0 font-mono text-[11px] font-medium text-foreground tabular-nums">
                                                        {durationRange}
                                                      </span>
                                                    </div>

                                                    <div className="flex items-center justify-between gap-1.5 text-[11px] text-muted-foreground">
                                                      <span
                                                        className="inline-flex min-w-0 items-center gap-1 truncate"
                                                        title={item.deviceName}
                                                      >
                                                        <SmartphoneIcon className="size-3 shrink-0" aria-hidden="true" />
                                                        <span className="truncate">
                                                          {block.items.some((other) => other.contentId !== item.contentId)
                                                            ? `${item.contentCode ?? item.contentId} · ${item.deviceName}`
                                                            : item.deviceName}
                                                        </span>
                                                      </span>
                                                      {itemStatus && (
                                                        <Badge variant={itemStatus.variant} size="xs" className="shrink-0 gap-1">
                                                          {itemStatus.kind === 'running' && (
                                                            <span
                                                              aria-hidden="true"
                                                              className="size-1.5 animate-pulse rounded-full bg-current"
                                                            />
                                                          )}
                                                          {itemStatus.label}
                                                        </Badge>
                                                      )}
                                                    </div>
                                                  </div>
                                                )
                                              })}
                                              <button
                                                type="button"
                                                aria-label={`Ringkas ${codeLabel}`}
                                                onClick={() => toggleBlockExpanded(blockKey)}
                                                className="flex w-full cursor-pointer items-center justify-end rounded px-1 py-0.5 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                              >
                                                <ChevronUpIcon className="size-3.5" aria-hidden="true" />
                                              </button>
                                            </div>
                                          )}
                                        </div>
                                      )
                                    })}
                                  </div>
                                </td>
                              )
                            })}
                          </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <Dialog open={batchOpen} onOpenChange={setBatchOpen}>
            <DialogContent className="flex max-h-[85vh] flex-col gap-3 overflow-hidden sm:max-w-4xl">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <LayersIcon className="size-4" aria-hidden="true" />
                  Auto-Fill Seminggu
                </DialogTitle>
                <DialogDescription>
                  Jadwalkan beberapa Content siap pakai sekaligus ke blok kosong seminggu penuh tanpa bentrok.
                </DialogDescription>
              </DialogHeader>
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-5">
                  <Field>
                    <FieldLabel>Filter HP</FieldLabel>
                    <Select
                      value={deviceFilter}
                      onValueChange={handleDeviceFilterChange}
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
                                const range = formatPlatformDurationWindow(slot.scheduledAt)?.range
                                return (
                                  <Badge key={slot.platform} variant="outline" size="xs" className="gap-1">
                                    {logo && (
                                      /* eslint-disable-next-line @next/next/no-img-element */
                                      <img
                                        src={logo}
                                        alt={platformDisplayName(slot.platform)}
                                        className={cn(
                                          'size-3 object-contain',
                                          logoInvertsOnDark(slot.platform) && 'dark:invert',
                                        )}
                                      />
                                    )}
                                    <span>{platformDisplayName(slot.platform)}</span>
                                    {range && (
                                      <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                        {range}
                                      </span>
                                    )}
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
                                <Link
                                  href={`/content?item=${encodeURIComponent(candidate.contentId)}`}
                                  onClick={(event) => {
                                    if (
                                      onOpenContent &&
                                      !event.metaKey &&
                                      !event.ctrlKey &&
                                      !event.shiftKey &&
                                      !event.altKey &&
                                      event.button === 0
                                    ) {
                                      event.preventDefault()
                                      setBatchOpen(false)
                                      onOpenContent(candidate.contentId)
                                      return
                                    }
                                    setBatchOpen(false)
                                  }}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-primary underline underline-offset-2"
                                >
                                  Lengkapi
                                  <ExternalLinkIcon className="size-3" aria-hidden="true" />
                                </Link>
                              </>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>
    </div>
  )
}

/**
 * Dialog wrapper around `MobileWeeklyPlannerPanel` retained for callers that prefer a modal.
 */
export function MobileWeeklyPlannerDialog({
  canEdit = false,
  onChanged,
}: {
  canEdit?: boolean
  onChanged?: () => void
}) {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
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
        <MobileWeeklyPlannerPanel canEdit={canEdit} onChanged={onChanged} active={open} />
      </DialogContent>
    </Dialog>
  )
}
