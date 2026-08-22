/**
 * Business-day boundary pinned to WIB (Asia/Jakarta) — the team's timezone.
 * Never use the server clock's local zone: the VPS TZ is whatever the
 * container happens to have, and quota windows must not shift with it.
 */

export const BUSINESS_TIMEZONE = 'Asia/Jakarta'

/** ISO timestamp of local midnight in the business timezone for `now`'s day. */
export function startOfTodayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now) // "YYYY-MM-DD"
  // WIB is a fixed UTC+7 offset (no DST), so midnight WIB is exactly 17:00Z the previous day.
  return new Date(`${parts}T00:00:00+07:00`).toISOString()
}
