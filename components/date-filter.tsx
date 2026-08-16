'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { format } from 'date-fns'
import { id as localeId } from 'date-fns/locale'
import { CalendarDays } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { trackerHref } from '@/lib/tracker'

/** Date filter that applies immediately when a day is picked — no submit button needed. */
export function DateFilter({
  collectionId,
  accountId,
  date,
  view,
}: {
  collectionId?: string
  accountId?: string
  date?: string
  view: 'table' | 'kanban'
}) {
  const router = useRouter()
  const selected = date ? new Date(`${date}T00:00:00`) : undefined

  const apply = (next: Date | undefined) =>
    router.push(
      trackerHref({
        collection: collectionId,
        account: accountId,
        date: next ? format(next, 'yyyy-MM-dd') : undefined,
        view,
      }),
    )

  return (
    <div className="flex items-center gap-2">
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className="w-auto justify-start font-normal">
            <CalendarDays />
            {selected ? format(selected, 'd MMMM yyyy', { locale: localeId }) : 'Semua tanggal'}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar locale={localeId} mode="single" selected={selected} onSelect={apply} autoFocus />
        </PopoverContent>
      </Popover>
      {date && (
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
