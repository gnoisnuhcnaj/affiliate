/**
 * Business-day boundary pinned to WIB (Asia/Jakarta) — the team's timezone.
 * Never use the server clock's local zone: the VPS TZ is whatever the
 * container happens to have, and quota windows must not shift with it.
 */

export const BUSINESS_TIMEZONE = 'Asia/Jakarta'

/** Calendar date (YYYY-MM-DD) in the business timezone for `now`'s day. */
function businessDateParts(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now) // "YYYY-MM-DD"
}

/** ISO timestamp of local midnight in the business timezone for `now`'s day. */
export function startOfTodayIso(now: Date = new Date()): string {
  const parts = businessDateParts(now)
  // WIB is a fixed UTC+7 offset (no DST), so midnight WIB is exactly 17:00Z the previous day.
  return new Date(`${parts}T00:00:00+07:00`).toISOString()
}

/**
 * ISO timestamp of midnight in the business timezone, `days` calendar days
 * before `now`'s business day. Shifting the calendar date (not subtracting
 * 24h*n from the instant) keeps the boundary pinned to WIB midnight.
 */
export function daysAgoIso(days: number, now: Date = new Date()): string {
  const [y, m, d] = businessDateParts(now).split('-').map(Number)
  const shifted = new Date(Date.UTC(y, m - 1, d - days))
  return new Date(`${shifted.toISOString().slice(0, 10)}T00:00:00+07:00`).toISOString()
}

/**
 * Calendar date (YYYY-MM-DD) of an ISO timestamp in the business timezone.
 * Use for day bucketing: `postedAt` is stored in UTC, so slicing it directly
 * would push WIB posts near midnight into the previous day.
 */
export function businessDayKey(iso: string): string {
  return businessDateParts(new Date(iso))
}

/**
 * Today's calendar date (YYYY-MM-DD) in the business timezone. Use this for
 * date-only columns instead of `new Date().toISOString().slice(0, 10)`, which
 * yields the UTC date and is wrong for the whole 00:00–06:59 WIB window.
 */
export function businessDateToday(now: Date = new Date()): string {
  return businessDateParts(now)
}

/**
 * Whole business days between `iso` and `now` — 0 for anything created since
 * WIB midnight, 1 for yesterday, and so on.
 *
 * Compares CALENDAR DATES, not elapsed milliseconds: an item posted at 23:59
 * WIB is "New" for that day and "Yesterday" the next, even though only minutes
 * have passed. Subtracting instants would flip both labels mid-evening.
 */
export function businessDaysSince(iso: string, now: Date = new Date()): number {
  const then = new Date(iso)
  if (Number.isNaN(then.getTime())) return Number.POSITIVE_INFINITY
  const today = Date.parse(`${businessDateParts(now)}T00:00:00+07:00`)
  const thatDay = Date.parse(`${businessDateParts(then)}T00:00:00+07:00`)
  // Integer division of exact day boundaries — no DST in WIB, so this is exact.
  return Math.round((today - thatDay) / 86_400_000)
}

/** Badges older than this stop showing, so the gallery stays uncluttered. */
export const FRESHNESS_MAX_DAYS = 7

/**
 * Freshness badge for a library card: "New" today, "Yesterday", then the exact
 * day count ("3 days", "4 days", …). Null once the item is past
 * `FRESHNESS_MAX_DAYS` (or carries an unparseable date).
 *
 * The day count is exact, never a bucketed range: an earlier version collapsed
 * days 3-7 into "3-7 days", which read as a guess sitting next to "2 days" —
 * the same badge naming one day precisely and the next one vaguely.
 *
 * Intentionally has no "ago" suffix: the label sits inline next to the card's
 * own text, where brevity reads better than a full sentence.
 */
export function freshnessLabel(iso: string | null | undefined, now: Date | null = new Date()): string | null {
  if (!now) return null
  if (!iso) return null
  const days = businessDaysSince(iso, now)
  if (!Number.isFinite(days) || days < 0 || days > FRESHNESS_MAX_DAYS) return null
  if (days === 0) return 'New'
  if (days === 1) return 'Yesterday'
  return `${days} days`
}
