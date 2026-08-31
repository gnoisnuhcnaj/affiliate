export function formatCount(n: number): string {
  return n.toLocaleString('id-ID')
}

/**
 * Timestamp for the dashboard tables, e.g. "30 Agu 2026, 10.00".
 *
 * Unparseable input is returned as-is rather than rendered: `toLocaleString`
 * on an invalid Date yields the English "Invalid Date", which would leak into
 * the UI. This guard came from the duplicate in lib/metrics-format.ts that
 * this function replaced (both are merged here, 2026-08-31).
 */
export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
}

/** Indonesian relative time; falls back to a short date after 24 hours. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const diffMs = now.getTime() - new Date(iso).getTime()
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return 'baru saja'
  if (minutes < 60) return `${minutes} menit lalu`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} jam lalu`
  return new Date(iso).toLocaleDateString('id-ID', { dateStyle: 'medium' })
}
