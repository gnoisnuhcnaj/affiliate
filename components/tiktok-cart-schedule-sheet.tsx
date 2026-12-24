'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertCircleIcon, CalendarClockIcon, ExternalLinkIcon, RefreshCwIcon, ShoppingBagIcon, SmartphoneIcon, SparklesIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertAction, AlertDescription } from '@/components/reui/alert'
import { Badge } from '@/components/reui/badge'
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
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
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
import { AUTO_SCHEDULE_TIKTOK_CART_API } from '@/lib/api-paths'
import { businessDateToday } from '@/lib/day-window'
import { getBrokenDeviceSlotIssue } from '@/lib/device-slot-types'
import {
  DEFAULT_TIKTOK_ORGANIC_MIN_DAYS,
  DEFAULT_TIKTOK_ORGANIC_MIN_VIEWS,
  sortPendingTikTokCartForBatch,
  type BatchScheduleTikTokCartResult,
  type PendingTikTokCartItem,
} from '@/lib/tiktok-cart-scheduling-shared'
import { formatWibStamp } from '@/lib/wib-time'

function defaultScheduleDraft(item: PendingTikTokCartItem): { date: string; time: string } {
  // An already scheduled job starts from its own time, so "Geser Jam" never moves it unasked.
  const scheduledMs = item.activeJob?.status === 'scheduled' ? Date.parse(item.activeJob.scheduledAt) : NaN
  if (Number.isFinite(scheduledMs)) {
    const wib = new Date(scheduledMs + 7 * 60 * 60_000).toISOString()
    return { date: wib.slice(0, 10), time: wib.slice(11, 16) }
  }
  return {
    date: businessDateToday(),
    time: '10:00',
  }
}

/**
 * Inline panel for TikTok publications uploaded organically without a cart yet.
 * Splits posts whose account has been reviewed as `Bisa Keranjang` (schedulable onto the bound HP)
 * from accounts still `Belum Dicek` (or holding a legacy orphan cart job). Accounts marked
 * `Upload Saja` (`not_ready`) without an active job are excluded automatically on the server.
 */
export function TikTokCartSchedulePanel({
  canEdit = false,
  onChanged,
  active = true,
  inline = false,
  onReadyCountChange,
}: {
  canEdit?: boolean
  onChanged?: () => void
  active?: boolean
  inline?: boolean
  onReadyCountChange?: (count: number) => void
}) {
  const [loading, setLoading] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [items, setItems] = useState<PendingTikTokCartItem[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [batchBusy, setBatchBusy] = useState(false)
  const [syncingViews, setSyncingViews] = useState(false)
  const [maturityFilter, setMaturityFilter] = useState<'all' | 'mature' | 'warming'>('all')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [scheduleDrafts, setScheduleDrafts] = useState<Record<string, { date: string; time: string }>>({})
  const [cancelTarget, setCancelTarget] = useState<{
    jobId: string
    unggahanId: string
    contentLabel: string
    accountUsername: string
    deviceName: string | null
    scheduledAt: string | null
  } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const res = await fetch(AUTO_SCHEDULE_TIKTOK_CART_API, { cache: 'no-store' })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        setLoadError(body?.error ?? 'Gagal memuat antrean pasang keranjang TikTok.')
        return
      }
      const data = (await res.json()) as { items?: PendingTikTokCartItem[] }
      const loaded = data.items ?? []
      setItems(loaded)
      setHasLoaded(true)
      setLoadError(null)
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev
        const validIds = new Set(
          loaded
            .filter(
              (item) =>
                item.tiktokCartStatus === 'ready' &&
                item.eligibility === 'ready_to_schedule' &&
                item.activeJob?.status !== 'running' &&
                item.activeJob?.status !== 'unknown',
            )
            .map((item) => item.unggahanId),
        )
        const next = new Set([...prev].filter((id) => validIds.has(id)))
        return next.size === prev.size ? prev : next
      })
    } catch {
      setLoadError('Gagal memuat antrean pasang keranjang TikTok. Periksa koneksi lalu coba lagi.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    void load()
  }, [active, load])

  const readyItems = useMemo(
    () => sortPendingTikTokCartForBatch(items.filter((item) => item.tiktokCartStatus === 'ready')),
    [items],
  )
  useEffect(() => {
    if (!hasLoaded) return
    onReadyCountChange?.(readyItems.length)
  }, [hasLoaded, onReadyCountChange, readyItems.length])
  const reviewItems = useMemo(
    () => items.filter((item) => item.tiktokCartStatus !== 'ready'),
    [items],
  )
  const matureReadyCount = useMemo(
    () => readyItems.filter((item) => item.organicMaturity === 'mature').length,
    [readyItems],
  )
  const warmingReadyCount = useMemo(
    () => readyItems.filter((item) => item.organicMaturity === 'warming').length,
    [readyItems],
  )
  const filteredReadyItems = useMemo(() => {
    if (maturityFilter === 'mature') {
      return readyItems.filter((item) => item.organicMaturity === 'mature')
    }
    if (maturityFilter === 'warming') {
      return readyItems.filter((item) => item.organicMaturity === 'warming')
    }
    return readyItems
  }, [readyItems, maturityFilter])

  const schedulableMatureIds = useMemo(
    () =>
      readyItems
        .filter(
          (item) =>
            item.eligibility === 'ready_to_schedule' &&
            item.organicMaturity === 'mature' &&
            item.activeJob?.status !== 'scheduled' &&
            item.activeJob?.status !== 'running' &&
            item.activeJob?.status !== 'unknown',
        )
        .map((item) => item.unggahanId),
    [readyItems],
  )

  const hasAnySchedulable = useMemo(
    () =>
      readyItems.some(
        (item) =>
          item.eligibility === 'ready_to_schedule' &&
          item.activeJob?.status !== 'running' &&
          item.activeJob?.status !== 'unknown',
      ),
    [readyItems],
  )

  const toggleSelect = (unggahanId: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(unggahanId)
      else next.delete(unggahanId)
      return next
    })
  }

  const batchSchedule = async () => {
    const orderedSelection = readyItems
      .filter((item) => selectedIds.has(item.unggahanId))
      .map((item) => item.unggahanId)
    if (orderedSelection.length === 0) return

    setBatchBusy(true)
    try {
      const res = await fetch(AUTO_SCHEDULE_TIKTOK_CART_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'batch_schedule',
          unggahanIds: orderedSelection,
        }),
      })
      const data = (await res.json().catch(() => null)) as BatchScheduleTikTokCartResult | null
      if (!res.ok || !data?.ok) {
        toast.error(data?.error ?? 'Gagal menjadwalkan batch pasang keranjang')
        return
      }
      const scheduledCount = data.scheduled.length
      const skippedCount = data.skipped.length
      toast.success(
        skippedCount > 0
          ? `${scheduledCount} video dijadwalkan ke blok kosong HP (${skippedCount} dilewati)`
          : `${scheduledCount} video dijadwalkan otomatis ke blok kosong HP`,
      )
      setSelectedIds(new Set())
      await load()
      onChanged?.()
    } catch {
      toast.error('Gagal menjadwalkan batch pasang keranjang')
    } finally {
      setBatchBusy(false)
    }
  }

  const schedule = async (item: PendingTikTokCartItem, useSmartSlot: boolean) => {
    setBusyId(item.unggahanId)
    try {
      let scheduledAt: string | undefined
      if (!useSmartSlot) {
        const draft = scheduleDrafts[item.unggahanId] ?? defaultScheduleDraft(item)
        if (!draft.date || !draft.time) {
          toast.error('Pilih tanggal dan jam WIB atau klik Blok Kosong Otomatis')
          return
        }
        const parsed = Date.parse(`${draft.date}T${draft.time}:00+07:00`)
        if (!Number.isFinite(parsed) || parsed <= Date.now()) {
          toast.error('Jadwal pasang keranjang harus berada di masa depan')
          return
        }
        scheduledAt = new Date(parsed).toISOString()
      }

      const res = await fetch(AUTO_SCHEDULE_TIKTOK_CART_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'schedule',
          unggahanId: item.unggahanId,
          ...(scheduledAt ? { scheduledAt } : {}),
        }),
      })
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; scheduledAt?: string; deviceName?: string; error?: string }
        | null
      if (!res.ok || !data?.ok) {
        toast.error(data?.error ?? 'Gagal menjadwalkan pasang keranjang')
        return
      }
      toast.success(
        `Pasang keranjang dijadwalkan di ${data.deviceName ?? 'HP'} · ${formatWibStamp(data.scheduledAt)} WIB`,
      )
      await load()
      onChanged?.()
    } catch {
      toast.error('Gagal menjadwalkan pasang keranjang')
    } finally {
      setBusyId(null)
    }
  }

  const cancelJob = async (jobId: string, unggahanId: string) => {
    setBusyId(unggahanId)
    try {
      const res = await fetch(AUTO_SCHEDULE_TIKTOK_CART_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel', jobId }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal membatalkan jadwal pasang keranjang')
        return
      }
      toast.success('Jadwal pasang keranjang dibatalkan')
      await load()
      onChanged?.()
    } catch {
      toast.error('Gagal membatalkan jadwal pasang keranjang')
    } finally {
      setBusyId(null)
    }
  }

  const confirmCancel = async () => {
    if (!cancelTarget) return
    const target = cancelTarget
    setCancelTarget(null)
    await cancelJob(target.jobId, target.unggahanId)
  }

  const queueViewsSync = async () => {
    if (syncingViews) return
    setSyncingViews(true)
    try {
      const res = await fetch(AUTO_SCHEDULE_TIKTOK_CART_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'queue_metrics_sync' }),
      })
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        queuedCount?: number
        error?: string
      } | null
      if (!res.ok || !data?.ok) {
        toast.error(data?.error ?? 'Gagal meminta sinkronisasi views dari HP')
        return
      }
      const count = data.queuedCount ?? 0
      toast.success(
        count > 0
          ? `${count} video TikTok masuk antrean cek views HP saat perangkat idle`
          : 'Belum ada video TikTok yang perlu disinkronkan views-nya',
      )
      await load()
    } catch {
      toast.error('Gagal meminta sinkronisasi views dari HP')
    } finally {
      setSyncingViews(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 space-y-1">
          {inline && (
            <p className="text-sm text-muted-foreground">
              Unggahan TikTok tayang organik terlebih dahulu tanpa keranjang. Jadwalkan pemasangan keranjang ke HP setelah akun berstatus Bisa Keranjang.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Akun TikTok berstatus Upload Saja (belum bisa keranjang) otomatis dilewati dan tidak masuk antrean ini.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {canEdit && items.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="shrink-0 gap-1"
              disabled={syncingViews}
              onClick={() => void queueViewsSync()}
            >
              <RefreshCwIcon className="size-3.5" aria-hidden="true" />
              {syncingViews ? 'Meminta…' : 'Sinkronkan Views HP'}
            </Button>
          )}
          {inline && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="shrink-0 gap-1"
              disabled={loading}
              onClick={() => void load()}
            >
              <RefreshCwIcon className={`size-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Segarkan
            </Button>
          )}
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
                onClick={() => void load()}
              >
                Coba lagi
              </Button>
            </AlertAction>
          </Alert>
        )}

        {loading && !hasLoaded ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : !hasLoaded ? null : (
          <Tabs defaultValue="ready" className="flex flex-1 flex-col gap-3">
            <TabsList className={inline ? 'grid w-full max-w-md grid-cols-2' : 'grid w-full grid-cols-2'}>
              <TabsTrigger value="ready">Siap Dijadwalkan ({readyItems.length})</TabsTrigger>
              <TabsTrigger value="review">Belum Dicek ({reviewItems.length})</TabsTrigger>
            </TabsList>

            <TabsContent value="ready" className="flex flex-col gap-3">
              {readyItems.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  Belum ada unggahan TikTok dari akun Bisa Keranjang yang menunggu dipasang keranjang.
                </p>
              ) : (
                <>
                  <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant={maturityFilter === 'all' ? 'secondary' : 'outline'}
                        onClick={() => setMaturityFilter('all')}
                      >
                        Semua ({readyItems.length})
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant={maturityFilter === 'mature' ? 'secondary' : 'outline'}
                        onClick={() => setMaturityFilter('mature')}
                      >
                        Matang Organik ({matureReadyCount})
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant={maturityFilter === 'warming' ? 'secondary' : 'outline'}
                        onClick={() => setMaturityFilter('warming')}
                      >
                        Dipanasin ({warmingReadyCount})
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Aturan organik: matang setelah H+{DEFAULT_TIKTOK_ORGANIC_MIN_DAYS} atau ≥{' '}
                      {DEFAULT_TIKTOK_ORGANIC_MIN_VIEWS.toLocaleString('id-ID')} views.
                    </p>
                    {canEdit && hasAnySchedulable && (
                      <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={batchBusy || schedulableMatureIds.length === 0}
                          onClick={() => setSelectedIds(new Set(schedulableMatureIds))}
                        >
                          Pilih Matang Organik ({schedulableMatureIds.length})
                        </Button>
                        {selectedIds.size > 0 && (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            disabled={batchBusy}
                            onClick={() => setSelectedIds(new Set())}
                          >
                            Bersihkan
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="xs"
                          disabled={batchBusy || selectedIds.size === 0}
                          onClick={() => void batchSchedule()}
                          className="ml-auto gap-1"
                        >
                          <SparklesIcon className="size-3.5" aria-hidden="true" />
                          Jadwalkan Batch ({selectedIds.size})
                        </Button>
                      </div>
                    )}
                  </div>

                  {filteredReadyItems.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                      Tidak ada video pada filter ini.
                    </p>
                  ) : (
                    filteredReadyItems.map((item) => {
                      const draft = scheduleDrafts[item.unggahanId] ?? defaultScheduleDraft(item)
                      const isBusy = busyId === item.unggahanId || batchBusy
                      const hasScheduled = item.activeJob?.status === 'scheduled'
                      const scheduledJob = hasScheduled ? item.activeJob : null
                      const canScheduleItem =
                        canEdit && item.eligibility === 'ready_to_schedule' && !isBusy
                      const canSelectForBatch =
                        canEdit &&
                        item.eligibility === 'ready_to_schedule' &&
                        item.activeJob?.status !== 'running' &&
                        item.activeJob?.status !== 'unknown'
                      const isSelected = selectedIds.has(item.unggahanId)

                      return (
                        <div
                          key={item.unggahanId}
                          className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex min-w-0 flex-1 items-start gap-2.5">
                              {canSelectForBatch && (
                                <Checkbox
                                  checked={isSelected}
                                  disabled={isBusy}
                                  aria-label={`Pilih ${item.contentCode ?? item.unggahanId}`}
                                  onCheckedChange={(checked) =>
                                    toggleSelect(item.unggahanId, checked === true)
                                  }
                                  className="mt-0.5"
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-semibold">
                                    {item.contentCode ?? item.contentId}
                                  </span>
                                  <span className="text-xs text-muted-foreground">
                                    @{item.accountUsername}
                                  </span>
                                  <Badge variant="outline" size="xs">
                                    H+{item.daysSinceUpload}
                                  </Badge>
                                  {item.views !== null && (
                                    <Badge variant="secondary" size="xs">
                                      {item.views.toLocaleString('id-ID')} views
                                    </Badge>
                                  )}
                                  {item.organicMaturity === 'mature' ? (
                                    <Badge variant="success-light" size="xs">
                                      {item.organicMaturityReason === 'views_reached'
                                        ? 'Matang · Views Naik'
                                        : 'Matang Organik'}
                                    </Badge>
                                  ) : (
                                    <Badge variant="warning-light" size="xs">
                                      Dipanasin · {item.daysUntilMature}h lagi
                                    </Badge>
                                  )}
                                </div>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                  Produk: {item.products.map((p) => p.name).join(', ')}
                                </p>
                              </div>
                            </div>
                            {item.linkUpload && (
                              <a
                                href={item.linkUpload}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-primary underline underline-offset-2"
                              >
                                Buka video
                                <ExternalLinkIcon className="size-3" aria-hidden="true" />
                              </a>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {item.deviceSlot ? (
                              <>
                                <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-2 py-0.5">
                                  <SmartphoneIcon className="size-3 text-muted-foreground" aria-hidden="true" />
                                  {item.deviceSlot.deviceName} · Slot {item.deviceSlot.slotNumber}/2
                                </span>
                                {item.eligibility === 'device_session_issue' && (
                                  <Badge variant="destructive-light" size="xs">
                                    {getBrokenDeviceSlotIssue(item.deviceSlot, 'TikTok')?.shortBadge ??
                                      'Perlu Cek HP'}
                                  </Badge>
                                )}
                              </>
                            ) : (
                              <Badge variant="destructive-light" size="xs">
                                Belum terikat ke HP
                              </Badge>
                            )}
                            {item.activeJob && (
                              <Badge
                                variant={
                                  item.activeJob.status === 'scheduled'
                                    ? 'info-light'
                                    : item.activeJob.status === 'unknown'
                                      ? 'warning-light'
                                      : item.activeJob.status === 'failed' || item.activeJob.status === 'missed'
                                        ? 'destructive-light'
                                        : 'secondary'
                                }
                                size="xs"
                              >
                                {item.activeJob.status === 'scheduled'
                                  ? `Terjadwal · ${formatWibStamp(item.activeJob.scheduledAt)} WIB`
                                  : item.activeJob.status === 'running'
                                    ? 'Sedang dipasang di HP'
                                    : item.activeJob.status === 'unknown'
                                      ? 'Perlu cek di HP'
                                      : item.activeJob.status === 'missed'
                                        ? 'Terlewat'
                                        : 'Gagal'}
                              </Badge>
                            )}
                          </div>

                          {item.activeJob?.failureMessage && (
                            <p className="text-xs text-destructive">{item.activeJob.failureMessage}</p>
                          )}

                          {item.eligibility === 'device_session_issue' && (
                            <p className="text-xs text-destructive">
                              {getBrokenDeviceSlotIssue(item.deviceSlot, 'TikTok')?.message ??
                                'Sesi TikTok di HP bermasalah — cek halaman Accounts → Koneksi perangkat.'}
                            </p>
                          )}

                          {item.eligibility === 'missing_post_url' && (
                            <p className="text-xs text-muted-foreground">
                              Isi link video TikTok asli di halaman Uploaded dulu sebelum menjadwalkan pasang keranjang.
                            </p>
                          )}

                          {canEdit && item.eligibility === 'ready_to_schedule' && (
                            <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                              <Input
                                type="date"
                                value={draft.date}
                                disabled={isBusy}
                                aria-label={`Tanggal keranjang ${item.contentCode ?? item.unggahanId}`}
                                className="h-8 w-36 text-xs"
                                onChange={(e) =>
                                  setScheduleDrafts((prev) => ({
                                    ...prev,
                                    [item.unggahanId]: { ...draft, date: e.target.value },
                                  }))
                                }
                              />
                              <Input
                                type="time"
                                value={draft.time}
                                disabled={isBusy}
                                aria-label={`Jam keranjang ${item.contentCode ?? item.unggahanId}`}
                                className="h-8 w-28 text-xs"
                                onChange={(e) =>
                                  setScheduleDrafts((prev) => ({
                                    ...prev,
                                    [item.unggahanId]: { ...draft, time: e.target.value },
                                  }))
                                }
                              />
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={!canScheduleItem}
                                onClick={() => void schedule(item, false)}
                                className="gap-1"
                              >
                                <CalendarClockIcon className="size-3.5" aria-hidden="true" />
                                {hasScheduled ? 'Geser Jam' : 'Jadwalkan'}
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                disabled={!canScheduleItem}
                                onClick={() => void schedule(item, true)}
                                className="gap-1"
                              >
                                <SparklesIcon className="size-3.5" aria-hidden="true" />
                                Blok Kosong Otomatis
                              </Button>
                              {scheduledJob && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="ghost"
                                  disabled={isBusy}
                                  onClick={() =>
                                    setCancelTarget({
                                      jobId: scheduledJob.id,
                                      unggahanId: item.unggahanId,
                                      contentLabel: item.contentCode ?? item.contentId,
                                      accountUsername: item.accountUsername,
                                      deviceName: item.deviceSlot?.deviceName ?? null,
                                      scheduledAt: scheduledJob.scheduledAt,
                                    })
                                  }
                                  className="gap-1 text-destructive"
                                >
                                  <XIcon className="size-3.5" aria-hidden="true" />
                                  Batalkan
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })
                  )}
                </>
              )}
            </TabsContent>

            <TabsContent value="review" className="flex flex-col gap-3">
              {reviewItems.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  Semua akun TikTok yang memiliki unggahan belum dikeranjangin sudah dicek.
                </p>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">
                    Unggahan di bawah ini berasal dari akun TikTok yang masih berstatus <strong>Belum Dicek</strong> (atau masih memiliki jadwal keranjang lama). Cek akunnya di halaman{' '}
                    <Link href="/accounts" className="font-medium text-primary underline underline-offset-2">
                      Account
                    </Link>{' '}
                    lalu ubah ke <strong>Bisa Keranjang</strong> agar bisa dijadwalkan, atau <strong>Upload Saja</strong> agar otomatis dilewati.
                  </p>
                  {reviewItems.map((item) => {
                    const scheduledJob = item.activeJob?.status === 'scheduled' ? item.activeJob : null
                    const isBusy = busyId === item.unggahanId || batchBusy
                    return (
                      <div
                        key={item.unggahanId}
                        className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/20 p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold">
                              {item.contentCode ?? item.contentId}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              @{item.accountUsername} · H+{item.daysSinceUpload}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={item.tiktokCartStatus === 'not_ready' ? 'warning-light' : 'secondary'}
                              size="xs"
                            >
                              {item.tiktokCartStatus === 'not_ready' ? 'Upload Saja' : 'Belum Dicek'}
                            </Badge>
                            {item.activeJob && (
                              <Badge
                                variant={
                                  item.activeJob.status === 'scheduled'
                                    ? 'info-light'
                                    : item.activeJob.status === 'failed' || item.activeJob.status === 'missed'
                                      ? 'destructive-light'
                                      : 'warning-light'
                                }
                                size="xs"
                              >
                                {item.activeJob.status === 'scheduled'
                                  ? `Terjadwal · ${formatWibStamp(item.activeJob.scheduledAt)} WIB`
                                  : item.activeJob.status === 'running'
                                    ? 'Sedang berjalan'
                                    : item.activeJob.status === 'unknown'
                                      ? 'Perlu cek di HP'
                                      : item.activeJob.status === 'missed'
                                        ? 'Terlewat'
                                        : 'Gagal'}
                              </Badge>
                            )}
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Produk: {item.products.map((p) => p.name).join(', ')}
                        </p>
                        {item.activeJob?.failureMessage && (
                          <p className="text-xs text-destructive">{item.activeJob.failureMessage}</p>
                        )}
                        {canEdit && scheduledJob && (
                          <div className="flex justify-end pt-1">
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() =>
                                setCancelTarget({
                                  jobId: scheduledJob.id,
                                  unggahanId: item.unggahanId,
                                  contentLabel: item.contentCode ?? item.contentId,
                                  accountUsername: item.accountUsername,
                                  deviceName: item.deviceSlot?.deviceName ?? null,
                                  scheduledAt: scheduledJob.scheduledAt,
                                })
                              }
                              className="gap-1 text-destructive"
                            >
                              <XIcon className="size-3.5" aria-hidden="true" />
                              Batalkan jadwal lama
                            </Button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </>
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
            <AlertDialogTitle>Batalkan jadwal pasang keranjang?</AlertDialogTitle>
            <AlertDialogDescription>
              {cancelTarget
                ? `Jadwal pasang keranjang ${cancelTarget.contentLabel} (@${cancelTarget.accountUsername})${cancelTarget.deviceName ? ` di ${cancelTarget.deviceName}` : ''}${cancelTarget.scheduledAt ? ` pada ${formatWibStamp(cancelTarget.scheduledAt)} WIB` : ''} akan dibatalkan.`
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
 * Sheet wrapper around `TikTokCartSchedulePanel` used by `/uploaded` and modal callers.
 */
export function TikTokCartScheduleSheet({
  canEdit = false,
  onChanged,
}: {
  canEdit?: boolean
  onChanged?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [readyCount, setReadyCount] = useState(0)

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-1.5">
          <ShoppingBagIcon className="size-4" aria-hidden="true" />
          <span>Keranjang TikTok</span>
          {readyCount > 0 && (
            <Badge variant="warning-light" size="xs">
              {readyCount}
            </Badge>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-4 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Antrean Pasang Keranjang TikTok</SheetTitle>
          <SheetDescription>
            Unggahan TikTok tayang organik terlebih dahulu tanpa keranjang. Jadwalkan pemasangan keranjang ke HP setelah akun berstatus Bisa Keranjang.
          </SheetDescription>
        </SheetHeader>
        <TikTokCartSchedulePanel
          canEdit={canEdit}
          onChanged={onChanged}
          active={open}
          onReadyCountChange={setReadyCount}
        />
      </SheetContent>
    </Sheet>
  )
}
