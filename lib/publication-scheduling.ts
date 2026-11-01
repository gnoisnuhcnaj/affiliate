/** Convert one explicit-offset ISO timestamp to canonical UTC, only if future. */
export function normalizeFutureScheduledAt(value: unknown, now = Date.now()): string | null {
  if (typeof value !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d{1,3}))?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(value)
  if (!match) return null
  const [, yearText, monthText, dayText, , , , , zone] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  if ((zone.startsWith('+14:') && zone !== '+14:00') || (zone.startsWith('-14:') && zone !== '-14:00')) return null
  const instant = Date.parse(value)
  if (!Number.isFinite(instant) || instant <= now) return null
  return new Date(instant).toISOString()
}

export interface PublicationCalendarAccount {
  id: string
  username: string
  platform: string
}

export interface PublicationCalendarEntry {
  queueId: string
  contentId: string
  contentCode: string | null
  scheduledAt: string
  status: string
  thumbnailUrl?: string | null
}

export interface PublicationCalendarResponse {
  account: PublicationCalendarAccount
  entries: PublicationCalendarEntry[]
}

/** UTC bounds for a WIB calendar month; end is exclusive. */
export function publicationCalendarMonthRange(month: string): { start: string; end: string } | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month)
  if (!match) return null
  const year = Number(match[1])
  const monthNumber = Number(match[2])
  const nextYear = monthNumber === 12 ? year + 1 : year
  const nextMonth = monthNumber === 12 ? 1 : monthNumber + 1
  const start = new Date(`${match[1]}-${match[2]}-01T00:00:00+07:00`)
  const end = new Date(`${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-01T00:00:00+07:00`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null
  return { start: start.toISOString(), end: end.toISOString() }
}
