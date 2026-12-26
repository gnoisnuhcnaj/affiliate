'use client'

import { useEffect, useId, useMemo, useState } from 'react'
import Image from 'next/image'
import { Smartphone, Sparkles } from 'lucide-react'
import { TZDate } from 'react-day-picker'
import { id } from 'date-fns/locale'
import { toast } from 'sonner'
import { Calendar } from '@/components/ui/calendar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { SETTINGS_BLOCK } from '@/lib/settings-list-styles'
import { cn } from '@/lib/utils'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/reui/badge'
import { BUSINESS_TIMEZONE, businessDateToday, businessDayKey } from '@/lib/day-window'
import { AUTO_SCHEDULE_AUTO_POST_API } from '@/lib/api-paths'
import { deviceSlotStatusBadge } from '@/lib/device-slot-types'
import {
  DEVICE_ACCOUNT_BLOCK_MINUTES,
  DEVICE_SCHEDULE_BUFFER_MINUTES,
  PRESET_WIB_SLOTS,
  buildDeviceAccountBlocks,
  findConflictingDeviceEntry,
  findNextAvailableDeviceSlot,
  type DeviceCalendarBusyEntry,
  type PublicationCalendarResponse,
} from '@/lib/publication-scheduling'

import type { StageKind } from '@/lib/publication-stages'

export interface ScheduleTarget {
  queueId: string
  kind?: StageKind
  expectedRevision?: number
}

const timeFormatter = new Intl.DateTimeFormat('id-ID', { timeZone: BUSINESS_TIMEZONE, hour: '2-digit', minute: '2-digit' })
const dateFormatter = new Intl.DateTimeFormat('id-ID', { timeZone: BUSINESS_TIMEZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

function formatWibInputClock(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(iso))
  const hour = parts.find(p => p.type === 'hour')?.value ?? '09'
  const minute = parts.find(p => p.type === 'minute')?.value ?? '00'
  return `${hour}:${minute}`
}

/** Local wall-clock input is always interpreted in WIB, regardless of the browser zone. */
function calendarDate(day: string) {
  return new TZDate(`${day}T12:00:00+07:00`, BUSINESS_TIMEZONE)
}

export function AutoPostScheduleDialog({ target, onClose, onSubmitted }: {
  target: ScheduleTarget
  onClose: () => void
  onSubmitted: () => void
}) {
  const fieldId = useId()
  const [date, setDate] = useState(() => businessDateToday())
  const [month, setMonth] = useState(() => businessDateToday().slice(0, 7))
  const [time, setTime] = useState('')
  const [calendar, setCalendar] = useState<{ month: string; data: PublicationCalendarResponse } | null>(null)
  const [failedLoad, setFailedLoad] = useState<{ month: string; message: string } | null>(null)
  const [reload, setReload] = useState(0)
  const [attempted, setAttempted] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [scheduleError, setScheduleError] = useState('')
  const [saving, setSaving] = useState(false)
  const [clockNow, setClockNow] = useState(() => Date.now())
  // Tag results with the requested month: old month entries never flash under a new caption.
  const data = calendar?.month === month ? calendar.data : null
  const loadError = failedLoad?.month === month ? failedLoad.message : ''

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ queueId: target.queueId, month })
    void fetch(`/api/auto-schedule/calendar?${query}`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const result = await response.json() as PublicationCalendarResponse & { error?: string }
        if (!response.ok) throw new Error(result.error || 'Gagal memuat jadwal akun.')
        if (controller.signal.aborted) return
        setCalendar({ month, data: result })
        setFailedLoad(null)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setFailedLoad({ month, message: error instanceof Error ? error.message : 'Gagal memuat jadwal akun.' })
      })
    return () => controller.abort()
  }, [target.queueId, month, reload])

  const entries = useMemo(() => data?.entries.filter(entry => businessDayKey(entry.scheduledAt) === date) ?? [], [data, date])
  const busyOnDay = useMemo(() => data?.deviceBusyEntries?.filter(entry => businessDayKey(entry.scheduledAt) === date) ?? [], [data, date])
  const occupied = useMemo(() => new Set(data?.entries.map(entry => businessDayKey(entry.scheduledAt)) ?? []), [data])
  const deviceBusyDays = useMemo(() => new Set(data?.deviceBusyEntries?.map(entry => businessDayKey(entry.scheduledAt)) ?? []), [data])
  const activeDeviceEntries = useMemo<DeviceCalendarBusyEntry[]>(() => {
    if (!data?.device) return []
    const ownActive: DeviceCalendarBusyEntry[] = data.entries.map(entry => ({
      queueId: entry.queueId,
      contentId: entry.contentId,
      contentCode: entry.contentCode,
      accountId: data.account.id,
      accountUsername: data.account.identity,
      platform: data.account.platform,
      scheduledAt: entry.scheduledAt,
      status: entry.status,
    }))
    return [...ownActive, ...(data.deviceBusyEntries ?? [])]
  }, [data])
  const deviceBadge = data?.device
    ? deviceSlotStatusBadge(
        { deviceState: data.device.state, deviceLastSeenAt: data.device.lastSeenAt },
        clockNow,
      )
    : null
  const timestamp = date && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? Date.parse(`${date}T${time}:00+07:00`) : NaN
  const iso = Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : ''
  const dateError = !date ? 'Pilih tanggal posting.' : ''
  const timeError = !time ? 'Pilih jam posting.' : !iso ? 'Tanggal atau jam tidak valid.' : ''

  const chooseDate = (next: string) => {
    setDate(next)
    if (next) setMonth(next.slice(0, 7))
    setSubmitError('')
    setScheduleError('')
  }

  const submit = async () => {
    setAttempted(true)
    setSubmitError('')
    setScheduleError('')
    if (dateError || timeError || !iso) return
    // Read the clock at the user action, not during render; server validates again.
    if (timestamp <= Date.now()) {
      setScheduleError('Jadwal harus berada di masa depan.')
      return
    }
    if (!data || loadError) {
      setSubmitError('Tunggu jadwal akun selesai dimuat atau coba lagi.')
      return
    }
    if (data.device) {
      const currentKey =
        target.kind === 'comment' ? `comment:${target.queueId}` : target.queueId
      const conflict = findConflictingDeviceEntry(iso, activeDeviceEntries, currentKey, {
        currentUsername: data.account.identity,
      })
      if (conflict) {
        const conflictHandle = conflict.accountUsername.replace(/^@+/, '')
        const sameAccount = conflictHandle.toLowerCase() === data.account.identity
        setScheduleError(
          sameAccount
            ? `Jam ini bentrok di ${data.device.name} dengan @${conflictHandle} (${conflict.platform} · ${timeFormatter.format(new Date(conflict.scheduledAt))} WIB). Beri jeda minimal ${DEVICE_SCHEDULE_BUFFER_MINUTES} menit.`
            : `Jam ini bentrok di ${data.device.name} dengan @${conflictHandle} (blok 1 jam akun · mulai ${timeFormatter.format(new Date(conflict.scheduledAt))} WIB). Pilih jam di luar blok ${DEVICE_ACCOUNT_BLOCK_MINUTES} menit akun tersebut.`,
        )
        return
      }
    }
    setSaving(true)
    try {
      const response = await fetch(AUTO_SCHEDULE_AUTO_POST_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...target, scheduledAt: iso }),
      })
      const result = await response.json().catch(() => null) as { stage?: string; error?: string } | null
      if (result?.stage === 'unknown' || response.status >= 500 || (response.ok && !result)) {
        toast.warning('Hasil penjadwalan belum pasti — periksa status, jangan kirim ulang.')
      } else if (!response.ok) {
        setSubmitError(result?.error ?? 'Gagal menjadwalkan Content.')
        return
      } else {
        toast.success('Content berhasil dijadwalkan.')
      }
      onSubmitted()
      onClose()
    } catch {
      // A lost response is not proof that the provider rejected the request.
      toast.warning('Hasil penjadwalan belum pasti — periksa status, jangan kirim ulang.')
      onSubmitted()
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
      <DialogContent className="sm:max-w-2xl" showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>
            {target.kind === 'comment' ? 'Jadwalkan Komentar Otomatis' : 'Jadwalkan Content'}
          </DialogTitle>
          <DialogDescription>
            {data ? `${data.account.platform} · @${data.account.username.replace(/^@+/, '')}` : 'Memuat kalender akun tujuan…'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col gap-4">
          {data?.device && deviceBadge && (
            <div className={cn(SETTINGS_BLOCK, 'flex flex-col gap-1 text-xs')}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Smartphone className="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate font-medium">
                    {data.device.name}
                    <span className="text-muted-foreground font-normal"> · {data.device.bridgeName}</span>
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Badge variant="outline" size="sm">Slot {data.device.slotNumber}/2</Badge>
                  <Badge variant={deviceBadge.variant} size="sm">{deviceBadge.label}</Badge>
                </div>
              </div>
              {deviceBadge.label !== 'Terhubung' && (
                <p className="text-muted-foreground">
                  Perangkat sedang tidak terhubung. Pastikan konektor Windows dan HP aktif sebelum jam tayang tiba.
                </p>
              )}
            </div>
          )}
          <p className="px-1 text-xs text-muted-foreground">
            {data?.device
              ? `Menampilkan jadwal akun ini dan jam sibuk ${data.device.name} (blok sesi akun 1 jam, jeda ${DEVICE_SCHEDULE_BUFFER_MINUTES} menit antar platform). Semua waktu dalam WIB.`
              : 'Hanya jadwal akun ini yang dibuat melalui aplikasi. Semua waktu dalam WIB.'}
          </p>
          <div className={cn(SETTINGS_BLOCK, 'flex min-w-0 flex-col gap-4 p-3 sm:flex-row sm:p-4')}>
            <Calendar
              className="w-full bg-transparent p-0 sm:w-auto [--cell-size:--spacing(10)] sm:[--cell-size:--spacing(9)]"
              mode="single"
              locale={id}
              timeZone={BUSINESS_TIMEZONE}
              today={calendarDate(businessDateToday())}
              month={calendarDate(`${month}-01`)}
              onMonthChange={value => chooseDate(businessDayKey(value.toISOString()))}
              selected={date ? calendarDate(date) : undefined}
              onSelect={value => chooseDate(value ? businessDayKey(value.toISOString()) : '')}
              disabled={saving}
              modifiers={{
                scheduled: day => occupied.has(businessDayKey(day.toISOString())),
                deviceBusy: day => deviceBusyDays.has(businessDayKey(day.toISOString())),
              }}
              modifiersClassNames={{
                scheduled: 'underline decoration-primary decoration-2 underline-offset-4',
                deviceBusy: 'underline decoration-warning decoration-2 underline-offset-4',
              }}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-3" aria-busy={!data && !loadError}>
              <p className="text-sm font-medium">{date ? dateFormatter.format(calendarDate(date)) : 'Pilih tanggal'}</p>
              {loadError ? (
                <div className="flex flex-col items-start gap-2" role="alert">
                  <p>{loadError}</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => { setFailedLoad(null); setReload(value => value + 1) }}>Coba lagi</Button>
                </div>
              ) : !data ? (
                <div role="status" className="flex flex-col gap-3">
                  <span className="sr-only">Memuat jadwal…</span>
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : entries.length === 0 && busyOnDay.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada Content terjadwal pada tanggal ini.</p>
              ) : (
                <div className="flex max-h-56 flex-col gap-3 overflow-y-auto">
                  {entries.length > 0 && (
                    <ul className="flex flex-col gap-3" aria-label="Jadwal Content akun">
                      {entries.map(entry => (
                        <li key={entry.queueId} className="flex items-start gap-3 border-b pb-3">
                          {entry.thumbnailUrl && <Image src={entry.thumbnailUrl} alt="" width={40} height={40} className="size-10 shrink-0 rounded-lg object-cover" unoptimized />}
                          <div className="flex min-w-0 flex-col gap-1">
                            <span className="text-sm font-medium tabular-nums">{timeFormatter.format(new Date(entry.scheduledAt))} WIB</span>
                            <span className="truncate text-sm">{entry.contentCode ?? entry.contentId}</span>
                            <Badge variant={entry.status === 'unknown' ? 'warning-light' : entry.status === 'completed' ? 'success-light' : entry.status === 'failed' ? 'destructive-light' : 'info-light'}>{entry.status === 'unknown' ? 'Perlu verifikasi' : entry.status === 'completed' ? 'Terbit' : entry.status === 'failed' ? 'Gagal' : entry.status === 'submitting' ? 'Menjadwalkan' : 'Terjadwal'}</Badge>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {busyOnDay.length > 0 && data.device && (
                    <div className="flex flex-col gap-2">
                      <p className="text-xs font-medium text-muted-foreground">Jam sibuk {data.device.name}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {buildDeviceAccountBlocks(busyOnDay).map(block => (
                          <Badge key={`${block.identityUsername}-${block.startIso}`} variant="outline" size="sm">
                            {timeFormatter.format(new Date(block.startIso))}–{timeFormatter.format(new Date(block.endIso))} WIB · Blok @{block.identityUsername}
                          </Badge>
                        ))}
                      </div>
                      <ul className="flex flex-col gap-2" aria-label="Jam sibuk perangkat">
                        {busyOnDay.map(entry => (
                          <li key={entry.queueId} className="bg-muted/60 flex items-start justify-between gap-2 rounded-2xl px-2.5 py-2 text-xs">
                            <div className="flex min-w-0 flex-col gap-0.5">
                              <span className="font-medium tabular-nums">{timeFormatter.format(new Date(entry.scheduledAt))} WIB</span>
                              <span className="text-muted-foreground truncate">
                                @{entry.accountUsername.replace(/^@+/, '')} · {entry.platform}
                              </span>
                              <span className="truncate">
                                {entry.jobKind === 'tiktok_cart'
                                  ? `Pasang Keranjang · ${entry.contentCode ?? entry.contentId}`
                                  : (entry.contentCode ?? entry.contentId)}
                              </span>
                            </div>
                            <Badge variant="warning-light" size="sm">HP sibuk</Badge>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          <p className="px-1 text-xs text-muted-foreground">Tanggal bergaris bawah memiliki jadwal Content.</p>
          {data?.device && date && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium">Slot cepat (WIB)</p>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={saving}
                  onClick={() => {
                    const nextIso = findNextAvailableDeviceSlot(activeDeviceEntries, data.account.identity, {
                      currentQueueId: target.queueId,
                    })
                    chooseDate(businessDayKey(nextIso))
                    setTime(formatWibInputClock(nextIso))
                  }}
                >
                  <Sparkles className="size-3" aria-hidden="true" />
                  Isi Slot Kosong Berikutnya
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {PRESET_WIB_SLOTS.map(slot => {
                  const slotMs = Date.parse(`${date}T${slot}:00+07:00`)
                  const slotConflict = Number.isFinite(slotMs)
                    ? findConflictingDeviceEntry(new Date(slotMs).toISOString(), activeDeviceEntries, target.queueId, {
                        currentUsername: data.account.identity,
                      })
                    : null
                  return (
                    <Button
                      key={slot}
                      type="button"
                      size="xs"
                      variant={time === slot ? 'default' : 'outline'}
                      disabled={saving}
                      onClick={() => {
                        setTime(slot)
                        setSubmitError('')
                        setScheduleError('')
                      }}
                    >
                      {slotConflict ? `${slot} · Sibuk` : slot}
                    </Button>
                  )
                })}
              </div>
            </div>
          )}
          <FieldGroup>
            <Field data-invalid={attempted && !!dateError}>
              <FieldLabel htmlFor={`${fieldId}-date`}>Tanggal posting</FieldLabel>
              <Input id={`${fieldId}-date`} type="date" value={date} disabled={saving} aria-invalid={attempted && !!dateError} onChange={event => chooseDate(event.target.value)} />
              {attempted && dateError && <FieldError>{dateError}</FieldError>}
            </Field>
            <Field data-invalid={attempted && !!(timeError || scheduleError)}>
              <FieldLabel htmlFor={`${fieldId}-time`}>Jam posting (WIB)</FieldLabel>
              <Input id={`${fieldId}-time`} type="time" value={time} disabled={saving} aria-invalid={attempted && !!(timeError || scheduleError)} onChange={event => { setTime(event.target.value); setSubmitError(''); setScheduleError('') }} />
              {attempted && (timeError || scheduleError) && <FieldError>{timeError || scheduleError}</FieldError>}
            </Field>
          </FieldGroup>
          {submitError && <FieldError>{submitError}</FieldError>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Batal</Button>
          <Button type="button" disabled={saving} onClick={() => void submit()}>{saving ? 'Menjadwalkan…' : 'Jadwalkan'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
