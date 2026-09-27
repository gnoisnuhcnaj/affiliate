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
 *
 * A day-only value is read as MIDNIGHT WIB, matching how `parseManualTime`
 * writes one. Without that, `new Date('2026-09-10')` is UTC midnight and prints
 * 07.00 — an artefact of the JavaScript date grammar, not a Jakarta time anyone
 * meant. `formatWibStamp` needs a day-only record to land on the first minute
 * of its own day, and this is the branch that makes it.
 */
export function formatWibTime(iso: string | null): string {
  if (!iso) return '—'
  const date = toWibInstant(iso)
  if (!date) return '—'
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

/**
 * A stored value as the instant it means, or null when it is not a date.
 *
 * A bare `YYYY-MM-DD` is a WALL CLOCK in Jakarta — the same reading
 * `parseManualTime` applies when it writes one — so it is pinned to
 * `T00:00:00+07:00`. Anything carrying its own zone is already an instant and
 * is passed through untouched.
 */
function toWibInstant(iso: string): Date | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const day = new Date(`${iso}T00:00:00${WIB_OFFSET}`)
    return Number.isNaN(day.getTime()) ? null : day
  }
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * One instant, one line, in ONE form — "24 September 2026, 14.30".
 *
 * The panel renders this line in three places — the queue row's steps
 * (`stageSubtitle`), the row-less platform rows and the TikTok source row
 * (`doneStepSubtitle`) — and they did not agree. Two went through
 * `formatWib`/`formatWibDate` and printed the month short ("19 Sep 2026"); the
 * third through `formatWibLong`+`formatWibTime` and printed it long ("19
 * September 2026"). Same panel, same field, two spellings, and a column of them
 * read as if the dates were different kinds of fact (reported 2026-09-27).
 *
 * A day-only value renders as `00.00`, which IS an invented hour. The operator
 * asked for every completed step to read the same way, and mixed lengths were
 * the thing being reported — so the display is one shape, and midnight WIB is
 * at least the truthful floor (the first minute of the day, not a random time).
 * `hasClockTime` stays for callers that genuinely need to know whether a clock
 * was ever recorded; this one is the display, and the display does not branch.
 */
export function formatWibStamp(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return `${formatWibLong(iso)}, ${formatWibTime(iso)}`
}

/**
 * A stored publication time for a table cell — the clock shown only when one
 * was actually recorded.
 *
 * Mixed precision is real in this column, not hypothetical. `unggahans.uploaded_at`
 * holds `2026-08-30` (rows written before the form asked for a clock), a WIB
 * wall clock like `2026-09-10T13:00` (the Unggahan and Quick Report forms post
 * their `datetime-local` value straight through), and a full instant with a zone
 * (`parsePublicationDate` writes one for Manual). All three mean a Jakarta wall
 * clock, but only two of them carry a time of day.
 *
 * `formatWibStamp` flattens them to one line and would print `07.00` for the
 * first — an hour nobody entered, invented by `new Date` reading a bare date as
 * UTC midnight. So a day-only record keeps rendering as its day, and anything
 * carrying a clock goes through `parseManualTime` first, which resolves all
 * three shapes to one instant and reads it as Jakarta time no matter which zone
 * the reader's own machine is in.
 */
export function formatWibRecorded(iso: string | null | undefined): string {
  const parsed = parseManualTime(iso ?? '')
  if (!parsed) return '—'
  return parsed.precision === 'date' ? formatWibDate(parsed.iso) : formatWib(parsed.iso, { zone: false })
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
