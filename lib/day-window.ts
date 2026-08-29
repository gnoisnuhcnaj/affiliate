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
