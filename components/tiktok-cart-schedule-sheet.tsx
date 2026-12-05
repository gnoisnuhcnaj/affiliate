'use client'

import { useCallback, useMemo, useState } from 'react'
import Link from 'next/link'
import { CalendarClockIcon, ExternalLinkIcon, ShoppingBagIcon, SmartphoneIcon, SparklesIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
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
import type { PendingTikTokCartItem } from '@/lib/tiktok-cart-scheduling'
import { formatWibStamp } from '@/lib/wib-time'

/**
 * Dedicated queue sheet for TikTok publications uploaded organically without a cart yet.
 * Splits posts whose account has been reviewed as `Siap Keranjang` (schedulable onto the bound HP)
 * from accounts still awaiting cart readiness review in `/accounts`.
 */
export function TikTokCartScheduleSheet({
  canEdit = false,
  onChanged,
}: {
  canEdit?: boolean
  onChanged?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [items, setItems] = useState<PendingTikTokCartItem[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [scheduleDrafts, setScheduleDrafts] = useState<Record<string, { date: string; time: string }>>({})

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(AUTO_SCHEDULE_TIKTOK_CART_API, { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as { items?: PendingTikTokCartItem[] }
      setItems(data.items ?? [])
    } catch {
      // Keep last known rows on transient error.
    } finally {
      setLoading(false)
    }
  }, [])

  const readyItems = useMemo(
    () => items.filter((item) => item.tiktokCartStatus === 'ready'),
    [items],
  )
  const reviewItems = useMemo(
    () => items.filter((item) => item.tiktokCartStatus !== 'ready'),
    [items],
  )

  const schedule = async (item: PendingTikTokCartItem, useSmartSlot: boolean) => {
    setBusyId(item.unggahanId)
    try {
      let scheduledAt: string | undefined
      if (!useSmartSlot) {
        const draft = scheduleDrafts[item.unggahanId]
        if (!draft?.date || !draft?.time) {
          toast.error('Pilih tanggal dan jam WIB atau klik Pilih Blok Otomatis')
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

  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (nextOpen) void load()
      }}
    >
      <SheetTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-1.5">
          <ShoppingBagIcon className="size-4" aria-hidden="true" />
          <span>Keranjang TikTok</span>
          {readyItems.length > 0 && (
            <Badge variant="warning-light" size="xs">
              {readyItems.length}
            </Badge>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-4 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Antrean Pasang Keranjang TikTok</SheetTitle>
          <SheetDescription>
            Unggahan TikTok tayang organik terlebih dahulu tanpa keranjang. Jadwalkan pemasangan keranjang ke HP setelah akun berstatus Siap Keranjang.
          </SheetDescription>
        </SheetHeader>

        {loading && items.length === 0 ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <Tabs defaultValue="ready" className="flex flex-1 flex-col gap-3">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="ready">Siap Dijadwalkan ({readyItems.length})</TabsTrigger>
              <TabsTrigger value="review">Menunggu Review Akun ({reviewItems.length})</TabsTrigger>
            </TabsList>

            <TabsContent value="ready" className="flex flex-col gap-3">
              {readyItems.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  Belum ada unggahan TikTok dari akun Siap Keranjang yang menunggu dipasang keranjang.
                </p>
              ) : (
                readyItems.map((item) => {
                  const draft = scheduleDrafts[item.unggahanId] ?? {
                    date: businessDateToday(),
                    time: '10:00',
                  }
                  const isBusy = busyId === item.unggahanId
                  const hasScheduled = item.activeJob?.status === 'scheduled'
                  const canScheduleItem =
                    canEdit && item.eligibility === 'ready_to_schedule' && !isBusy

                  return (
                    <div
                      key={item.unggahanId}
                      className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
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
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Produk: {item.products.map((p) => p.name).join(', ')}
                          </p>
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
                          <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-2 py-0.5">
                            <SmartphoneIcon className="size-3 text-muted-foreground" aria-hidden="true" />
                            {item.deviceSlot.deviceName} · Slot {item.deviceSlot.slotNumber}/2
                          </span>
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
                          {hasScheduled && item.activeJob && (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => void cancelJob(item.activeJob!.id, item.unggahanId)}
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
            </TabsContent>

            <TabsContent value="review" className="flex flex-col gap-3">
              {reviewItems.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  Semua akun TikTok yang memiliki unggahan belum dikeranjangin sudah berstatus Siap Keranjang.
                </p>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">
                    Unggahan di bawah ini ditahan untuk jadwal pasang keranjang sampai akunnya di-review dan diubah menjadi <strong>Siap Keranjang</strong> di halaman{' '}
                    <Link href="/accounts" className="font-medium text-primary underline underline-offset-2">
                      Account
                    </Link>
                    .
                  </p>
                  {reviewItems.map((item) => (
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
                        <Badge
                          variant={item.tiktokCartStatus === 'not_ready' ? 'warning-light' : 'secondary'}
                          size="xs"
                        >
                          {item.tiktokCartStatus === 'not_ready'
                            ? 'Belum Siap Keranjang'
                            : 'Belum Direview'}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Produk: {item.products.map((p) => p.name).join(', ')}
                      </p>
                    </div>
                  ))}
                </>
              )}
            </TabsContent>
          </Tabs>
        )}
      </SheetContent>
    </Sheet>
  )
}
