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
    return { iso: new Date(`${value}T00:00:00${WIB_OFFSET}`).toISOString(), precision: 'date' }
  }

  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(value)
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

/** Value for a `datetime-local` input, rendered in WIB rather than local time. */
export function toDatetimeLocalValue(iso: string | null): string {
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
