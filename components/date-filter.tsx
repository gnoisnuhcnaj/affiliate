'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Input } from '@/components/ui/input'
import { trackerHref } from '@/lib/tracker'

/** Date filter that applies immediately on change — no submit button needed. */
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

  return (
    <div className="flex items-center gap-2">
      <Input
        type="date"
        value={date ?? ''}
        onChange={(e) =>
          router.push(trackerHref({ collection: collectionId, account: accountId, date: e.target.value || undefined, view }))
        }
        className="w-auto"
      />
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
