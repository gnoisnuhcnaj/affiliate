/**
 * WIB datetime parsing and formatting for manual publication records.
 *
 * `datetime-local` gives "YYYY-MM-DDTHH:mm" with NO timezone, and reading it
 * with `new Date(...)` would interpret it in whatever zone the browser is in —
 * so the same keystrokes would mean a different instant in Jakarta than in a
 * browser set to UTC. Times are pinned to +07:00 explicitly instead.
 *
 * WIB has no DST, so the offset is a constant rather than a lookup.
 */

export const WIB_OFFSET = '+07:00'

export interface ParsedManualTime {
  /** ISO instant — what gets stored. */
  iso: string
  precision: 'instant' | 'date'
}

/**
 * Parse a manual time input into a stored instant.
 *
 * Both forms are accepted because history contains both: new submissions carry
 * a time, old rows only ever knew the day. The precision is returned alongside
 * so nobody later has to guess whether a midnight was real or invented.
 */
export function parseManualTime(input: string): ParsedManualTime | null {
  const value = input.trim()
  if (!value) return null

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const day = new Date(`${value}T00:00:00${WIB_OFFSET}`)
    // The same guard the clocked branch below has, and for the same reason: a
    // well-shaped but impossible date (`2026-13-45`) yields an Invalid Date,
    // and `toISOString` on that THROWS a RangeError rather than returning
    // "Invalid Date". Without this the caller gets an exception where the
    // contract promises null (found 2026-09-25, when parsePublicationDate
    // started delegating here).
    if (Number.isNaN(day.getTime())) return null
    return { iso: day.toISOString(), precision: 'date' }
  }

  // An input that already carries a zone is an instant, not a wall clock: it
  // is what a correction or another writer stores, and re-reading its digits as
  // WIB would shift it (measured 2026-09-25: `07:30Z` came back as 00.30 WIB).
  // Checked BEFORE the wall-clock branch, and the wall-clock pattern now
  // anchors its end — the old prefix regex matched a whole ISO string and threw
  // the zone away.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    const instant = new Date(value)
    if (Number.isNaN(instant.getTime())) return null
    return { iso: instant.toISOString(), precision: 'instant' }
  }

  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})$/.exec(value)
  if (!match) return null
  const [, date, hour, minute] = match
  const parsed = new Date(`${date}T${hour}:${minute}:00${WIB_OFFSET}`)
  if (Number.isNaN(parsed.getTime())) return null
  return { iso: parsed.toISOString(), precision: 'instant' }
}

/**
 * Format a stored instant for display in WIB, e.g. "10 Sep 2026, 14:30 WIB".
 *
 * `zone: false` drops the " WIB" suffix for places where the wall clock is
 * already unambiguous — the per-step subtitles sit inside a box whose header
 * says what they are, and repeating the zone on every line only adds noise.
 * The instant is still READ as Jakarta time either way; the option changes the
 * label, never the value, so the two forms can never disagree about the hour.
 */
export function formatWib(iso: string | null, options: { zone?: boolean } = {}): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
  return options.zone === false ? formatted : `${formatted} WIB`
}

/** Same, but date only — used when precision is 'date' so no time is implied. */
export function formatWibDate(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

/**
 * Long-form date, e.g. "24 September 2026" — no slashes, no dots.
 *
 * Requested 2026-09-24: the short form ("24 Sep 2026") is fine in a dense table
 * but reads cramped on a summary line. `formatToParts` is joined with a single
 * space because `Intl` with `month: 'long'` inserts narrow no-break spaces
 * before the day number in some locales, and the label is compared as plain text
 * elsewhere.
 */
export function formatWibLong(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const parts = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).formatToParts(date)
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''
  return [pick('day'), pick('month'), pick('year')].filter(Boolean).join(' ')
}

/**
 * Clock time only, e.g. "14.30" — paired with `formatWibLong` to render a
 * summary line as "24 September 2026, 14.30".
 *
 * A dot separates the digits because that is how Indonesian time is written,
 * and a colon in a dense label reads as a stray separator next to the date.
 */
export function formatWibTime(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const parts = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date)
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''
  return `${pick('hour')}.${pick('minute')}`
}

/** Value for a `datetime-local` input, rendered in WIB rather than local time. */export function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
  return parts.replace(', ', 'T')
}

/**
 * True when an ISO string carries a TIME, not just a calendar date.
 *
 * The stored forms differ by age: Unggahan recorded before the form asked for a
 * clock hold `2026-08-30` (day precision), while later ones hold a full instant
 * like `2026-09-10T13:00:00.000Z`. Rendering the first with `formatWib` would
 * print "30 Agu 2026, 07.00" — an hour nobody ever recorded, invented by the
 * midnight that `new Date('2026-08-30')` assumes.
 *
 * So the caller asks which precision it has, and only shows a clock when one is
 * really there. `parseManualTime` already classifies the same way when writing.
 */
export function hasClockTime(iso: string | null | undefined): boolean {
  if (!iso) return false
  // A date-only string is exactly `YYYY-MM-DD`; anything longer carries a time
  // (or at least a `T`), which is what the form started requiring.
  return /^\d{4}-\d{2}-\d{2}T/.test(iso)
}
