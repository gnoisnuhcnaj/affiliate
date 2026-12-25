'use client'

import { useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import { Check, ChevronLeft, ChevronsUpDown, Film, Plus } from 'lucide-react'
import { TZDate, type DayButton } from 'react-day-picker'
import { id as idLocale } from 'date-fns/locale'
import { PlatformLogoMark } from '@/components/accounts-shared-ui'
import { Button } from '@/components/ui/button'
import { Calendar, CalendarDayButton } from '@/components/ui/calendar'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { BUSINESS_TIMEZONE, businessDateToday, businessDayKey } from '@/lib/day-window'
import {
  buildRegisterDaySlots,
  type RegisterScheduleEntry,
  type RegisterScheduleMonth,
  type RegisterScheduleStatus,
} from '@/lib/register-schedule-day'
import {
  SETTINGS_CARD,
  SETTINGS_DROPDOWN,
  SETTINGS_HINT,
  SETTINGS_LABEL,
  SETTINGS_PILL,
  SETTINGS_ROUND_BUTTON,
  SETTINGS_ROW,
  SETTINGS_SURFACE,
  SETTINGS_TOP_BAR,
} from '@/lib/settings-list-styles'
import { cn } from '@/lib/utils'

const STATUS: Record<RegisterScheduleStatus, { label: string; tone: string }> = {
  scheduled: { label: 'Terjadwal', tone: 'text-info-foreground dark:text-info' },
  published: { label: 'Tayang', tone: 'text-success-foreground dark:text-success' },
  failed: { label: 'Gagal', tone: 'text-destructive' },
  check: { label: 'Perlu dicek', tone: 'text-warning-foreground dark:text-warning' },
}

const shortDay = new Intl.DateTimeFormat('id-ID', { timeZone: BUSINESS_TIMEZONE, weekday: 'short', day: 'numeric', month: 'short' })
const longDay = new Intl.DateTimeFormat('id-ID', { timeZone: BUSINESS_TIMEZONE, weekday: 'long', day: 'numeric', month: 'long' })
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: BUSINESS_TIMEZONE, hour: '2-digit', minute: '2-digit' })

const dayDate = (day: string) => new TZDate(`${day}T12:00:00+07:00`, BUSINESS_TIMEZONE)

/** Day cell with one dot per state, so a month reads at a glance. */
function ScheduleDayButton({ children, ...props }: React.ComponentProps<typeof DayButton>) {
  const { scheduled, published } = props.modifiers
  return (
    <CalendarDayButton {...props}>
      {children}
      <span className="absolute inset-x-0 bottom-1 flex h-1 justify-center gap-0.5 opacity-100!" aria-hidden="true">
        {published && <i className="size-1 rounded-full bg-success" />}
        {scheduled && <i className="size-1 rounded-full bg-info" />}
      </span>
    </CalendarDayButton>
  )
}

function TakenSlot({ entry }: { entry: RegisterScheduleEntry }) {
  const status = STATUS[entry.status]
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
        {entry.thumbnailUrl ? <Image src={entry.thumbnailUrl} alt="" fill unoptimized className="object-cover" /> : <Film className="size-4" aria-hidden="true" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-[15px] leading-4">
          {entry.contentCode}
          {!entry.own && <span className="text-muted-foreground"> · {entry.accountName}</span>}
        </span>
        <span className="flex items-center gap-1">
          {entry.platforms.map((platform) => (
            <PlatformLogoMark key={platform} platform={platform} size="sm" className="size-4 rounded-full" />
          ))}
        </span>
      </span>
      <span className={cn('shrink-0 text-sm', status.tone)}>{status.label}</span>
    </div>
  )
}

/** Pick an empty hour while seeing what is already scheduled and already live. */
export function RegisterScheduleField({
  account,
  accountLabel,
  slot,
  onSlotChange,
  later,
  onLaterChange,
  disabled,
}: {
  account: string
  accountLabel: string
  /** Start of the chosen hour; null follows the nearest free one. */
  slot: string | null
  onSlotChange: (slot: string | null) => void
  later: boolean
  onLaterChange: (later: boolean) => void
  disabled: boolean
}) {
  const today = businessDateToday()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [month, setMonth] = useState(today.slice(0, 7))
  const [loaded, setLoaded] = useState<{ key: string; data: RegisterScheduleMonth | null } | null>(null)
  const [nearest, setNearest] = useState<{ account: string; at: string | null } | null>(null)
  const [reload, setReload] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const key = `${account}|${month}|${reload}`
  const current = loaded?.key === key ? loaded : null
  const nextSlot = nearest?.account === account ? nearest.at : null
  const effective = slot ?? nextSlot
  const date = picked ?? (effective ? businessDayKey(effective) : today)

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ account, month })
    void fetch(`/api/auto-schedule/account-calendar?${query}`, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('load failed')
        const data = (await response.json()) as RegisterScheduleMonth
        if (controller.signal.aborted) return
        setLoaded({ key, data })
        setNearest({ account, at: data.nextSlot })
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ key, data: null })
      })
    return () => controller.abort()
  }, [account, month, key])

  const entries = useMemo(() => current?.data?.entries ?? [], [current])
  const slots = useMemo(() => buildRegisterDaySlots(entries, date, now), [entries, date, now])
  const days = (status: RegisterScheduleStatus) => {
    const keys = new Set(entries.filter((entry) => entry.own && entry.status === status).map((entry) => businessDayKey(entry.at)))
    return (day: Date) => keys.has(businessDayKey(day.toISOString()))
  }
  const showDay = (day: string) => {
    setPicked(day)
    setMonth(day.slice(0, 7))
  }
  const openPicker = () => {
    setNow(Date.now())
    setPicked(null)
    setMonth((effective ? businessDayKey(effective) : today).slice(0, 7))
    setOpen(true)
  }
  const choose = (next: string | null) => {
    onSlotChange(next)
    onLaterChange(false)
    setOpen(false)
  }

  return (
    <>
      <FieldGroup className={SETTINGS_CARD}>
        <Field orientation="horizontal" className={SETTINGS_ROW} data-disabled={disabled || undefined}>
          <FieldLabel htmlFor="register-schedule" className={SETTINGS_LABEL}>Jadwal</FieldLabel>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                id="register-schedule"
                type="button"
                variant="ghost"
                className="h-13 min-w-0 flex-1 justify-end gap-1.5 rounded-none p-0 text-base font-normal text-muted-foreground hover:bg-transparent focus-visible:border-transparent focus-visible:ring-0 aria-expanded:bg-transparent sm:text-[15px] dark:hover:bg-transparent"
                disabled={disabled}
              >
                <span className="truncate">
                  {later ? 'Tanpa jadwal' : effective ? `${shortDay.format(new Date(effective))}, ${clock.format(new Date(effective))} WIB` : current ? 'Pilih jadwal' : 'Mencari jam kosong…'}
                </span>
                <ChevronsUpDown className="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className={SETTINGS_DROPDOWN}>
              <DropdownMenuRadioGroup value={later ? 'none' : 'slot'}>
                {/* Leaving the picker without choosing an hour keeps the previous choice. */}
                <DropdownMenuRadioItem value="slot" onSelect={openPicker}>Pilih jadwal</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="none" onSelect={() => onLaterChange(true)}>Simpan tanpa jadwal</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </Field>
      </FieldGroup>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className={cn(SETTINGS_SURFACE, 'flex h-[min(56rem,calc(100dvh-3rem))] w-[calc(100vw-3rem)] flex-col gap-0 overflow-hidden rounded-[2rem] p-0 max-sm:h-dvh max-sm:w-screen max-sm:max-w-none max-sm:rounded-none sm:max-w-6xl')}
        >
          <DialogHeader className={cn(SETTINGS_TOP_BAR, 'absolute inset-x-0 top-0 m-0 flex-row')}>
            <Button type="button" variant="outline" className={SETTINGS_ROUND_BUTTON} aria-label="Kembali" onClick={() => setOpen(false)}><ChevronLeft /></Button>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <DialogTitle className="truncate">Pilih Jadwal</DialogTitle>
              <DialogDescription className="truncate text-xs">
                {accountLabel}
                {current?.data?.deviceName ? ` · ${current.data.deviceName}` : ''}
              </DialogDescription>
            </div>
            {nextSlot && (
              <Button
                type="button"
                variant="outline"
                className={SETTINGS_PILL}
                onClick={() => choose(null)}
              >
                Slot terdekat
              </Button>
            )}
          </DialogHeader>
          <div className="flex min-h-0 flex-1 scroll-pt-20 gap-5 px-4 pt-[4.75rem] max-md:flex-col max-md:overflow-y-auto max-md:pb-6 md:px-5 md:pb-5">
            <div className={cn(SETTINGS_CARD, 'flex shrink-0 flex-col p-4 md:overflow-y-auto md:p-5 md:pt-0')}>
              <Calendar
                mode="single"
                required
                locale={idLocale}
                timeZone={BUSINESS_TIMEZONE}
                fixedWeeks
                className="bg-transparent p-0 [--cell-size:--spacing(10)] max-md:w-full md:flex-1 md:text-base lg:[--cell-size:--spacing(14)] md:[&_.rdp-month]:h-full md:[&_.rdp-month\_grid]:flex md:[&_.rdp-month\_grid]:flex-1 md:[&_.rdp-month\_grid]:flex-col md:[&_.rdp-month\_caption]:h-13 md:[&_.rdp-nav]:h-13 md:[&_.rdp-months]:h-full md:[&_.rdp-weeks]:flex md:[&_.rdp-weeks]:flex-1 md:[&_.rdp-weeks]:flex-col md:[&_.rdp-weeks]:justify-between"
                today={dayDate(today)}
                month={dayDate(`${month}-01`)}
                onMonthChange={(value) => {
                  const next = businessDayKey(value.toISOString()).slice(0, 7)
                  showDay(next === today.slice(0, 7) ? today : `${next}-01`)
                }}
                selected={dayDate(date)}
                onSelect={(value) => showDay(businessDayKey(value.toISOString()))}
                modifiers={{ scheduled: days('scheduled'), published: days('published') }}
                components={{ DayButton: ScheduleDayButton }}
              />
              <div className="mt-3 flex gap-4 px-1 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-success" aria-hidden="true" />Tayang</span>
                <span className="flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-info" aria-hidden="true" />Terjadwal</span>
              </div>
            </div>
            <div className={cn(SETTINGS_CARD, 'flex min-w-0 flex-col max-md:shrink-0 md:flex-1')} aria-busy={!current}>
              <p className="flex min-h-13 shrink-0 items-center border-b px-5 text-base font-medium sm:text-[15px]">{longDay.format(dayDate(date))}</p>
              {!current ? (
                <div role="status" className="flex flex-col gap-2 p-5">
                  <span className="sr-only">Memuat jadwal…</span>
                  {[0, 1, 2, 3].map((row) => <Skeleton key={row} className="h-9 w-full rounded-full" />)}
                </div>
              ) : !current.data ? (
                <div role="alert" className="flex flex-col items-start gap-2 p-5 text-sm">
                  <p>Jadwal belum bisa dimuat.</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => setReload((value) => value + 1)}>Coba lagi</Button>
                </div>
              ) : slots.length === 0 ? (
                <p className={cn(SETTINGS_HINT, 'py-4')}>Tidak ada posting di hari ini.</p>
              ) : (
                <ol className="flex min-h-0 flex-1 flex-col md:overflow-y-auto">
                  {slots.map((row) => {
                    const chosen = !later && row.startIso === effective
                    return (
                      <li key={row.time ?? 'unknown'} className={cn(SETTINGS_ROW, 'flex shrink-0')}>
                        <span className={cn('w-11 shrink-0 tabular-nums', row.entries.length > 0 && 'text-muted-foreground')}>{row.time ?? <><span aria-hidden="true">–</span><span className="sr-only">Jam tidak tercatat</span></>}</span>
                        {row.entries.length > 0 ? (
                          <div className="flex min-w-0 flex-1 flex-col gap-2.5 py-2">
                            {row.entries.map((entry) => <TakenSlot key={entry.id} entry={entry} />)}
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            className={cn(
                              'h-13 min-w-0 flex-1 justify-end gap-2 rounded-none p-0 text-base font-normal hover:bg-transparent focus-visible:border-transparent focus-visible:ring-0 sm:text-[15px] dark:hover:bg-transparent',
                              chosen ? 'text-sky-600 hover:text-sky-600 dark:text-sky-400' : 'text-muted-foreground',
                            )}
                            aria-label={`Jadwalkan jam ${row.time}`}
                            aria-pressed={chosen}
                            onClick={() => choose(row.startIso)}
                          >
                            {chosen ? <>Content ini<Check className="size-4" aria-hidden="true" /></> : <>Kosong<Plus className="size-4" aria-hidden="true" /></>}
                          </Button>
                        )}
                      </li>
                    )
                  })}
                </ol>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
