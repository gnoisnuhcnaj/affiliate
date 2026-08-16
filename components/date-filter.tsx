'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { format } from 'date-fns'
import { id as localeId } from 'date-fns/locale'
import { CalendarDays } from 'lucide-react'
import type { DateRange } from 'react-day-picker'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { trackerHref } from '@/lib/tracker'

function parseDay(value?: string): Date | undefined {
  return value ? new Date(`${value}T00:00:00`) : undefined
}

// Exactly 12 years (11 past + current) so the year dropdown matches the
// month dropdown's height; both remain scrollable.
const CURRENT_YEAR = new Date().getFullYear()
const START_MONTH = new Date(CURRENT_YEAR - 11, 0, 1)
const END_MONTH = new Date(CURRENT_YEAR, 11, 31)

/** Date-range filter that applies immediately when a range is complete — no submit button needed. */
export function DateFilter({
  collectionId,
  accountId,
  from,
  to,
  view,
}: {
  collectionId?: string
  accountId?: string
  from?: string
  to?: string
  view: 'table' | 'kanban'
}) {
  const router = useRouter()
  const fromDay = parseDay(from)
  const toDay = parseDay(to)

  const label =
    fromDay && toDay
      ? `${format(fromDay, 'd MMM yyyy', { locale: localeId })} – ${format(toDay, 'd MMM yyyy', { locale: localeId })}`
      : fromDay
        ? `Sejak ${format(fromDay, 'd MMM yyyy', { locale: localeId })}`
        : 'Semua tanggal'

  const apply = (range: DateRange | undefined) => {
    // Only navigate once the range is complete; a half-picked range keeps the picker open.
    if (!range?.from || !range.to) return
    router.push(
      trackerHref({
        collection: collectionId,
        account: accountId,
        from: format(range.from, 'yyyy-MM-dd'),
        to: format(range.to, 'yyyy-MM-dd'),
        view,
      }),
    )
  }

  return (
    <div className="flex items-center gap-2">
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className="w-auto justify-start font-normal">
            <CalendarDays />
            {label}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            locale={localeId}
            mode="range"
            defaultMonth={fromDay}
            selected={{ from: fromDay, to: toDay }}
            onSelect={apply}
            numberOfMonths={2}
            captionLayout="dropdown"
            startMonth={START_MONTH}
            endMonth={END_MONTH}
            autoFocus
          />
        </PopoverContent>
      </Popover>
      {from && (
        <Link
          href={trackerHref({ collection: collectionId, account: accountId, view })}
          className="text-sm text-primary underline-offset-2 hover:underline"
        >
          Hapus filter tanggal
        </Link>
      )}
    </div>
  )
}
