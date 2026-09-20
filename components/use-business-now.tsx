'use client'

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * "Now" for client-rendered date math, or null before the first client paint.
 *
 * A server render and the browser's hydration happen at different instants, so
 * anything derived from `new Date()` — age badges, "today" highlighting — would
 * mismatch on hydration if computed during render. Callers render nothing
 * date-dependent until this settles.
 *
 * Re-checks every minute so a page left open past WIB midnight doesn't keep
 * showing "New" for something created yesterday.
 */
export function useBusinessNow(): Date | null {
  const [now, setNow] = useState<Date | null>(null)
  // Setting state in an effect is intentional here: the whole point is to NOT
  // compute "now" during render, where the server's instant and the browser's
  // would disagree and break hydration. Reading the clock after mount is the
  // fix, not the problem.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    setNow(new Date())
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}

/**
 * Age badge for a freshly created card. Renders nothing when `label` is null —
 * items past the 7-day window (or with an unreadable date) simply get no badge.
 *
 * `shrink-0 whitespace-nowrap` is deliberate: when it shares a row with a label,
 * the label truncates instead, so a long brand name or jenis never squeezes the
 * badge out. Purely decorative — the creation date is already readable in the
 * detail view, so screen readers skip it.
 */
export function FreshnessBadge({ label, className }: { label: string | null; className?: string }) {
  if (!label) return null
  return (
    <span
      aria-hidden
      className={cn(
        'shrink-0 whitespace-nowrap rounded-full bg-primary px-1.5 py-px text-[10px] font-semibold leading-4 text-primary-foreground shadow-sm',
        className,
      )}
    >
      {label}
    </span>
  )
}
