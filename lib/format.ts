/**
 * Local-time YYYY-MM-DD key for an ISO timestamp. `postedAt` values are ISO
 * strings in UTC; slicing them directly would bucket WIB posts near midnight
 * into the previous day, so day-based grouping must convert to local time.
 */
export function localDayKey(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function formatCount(n: number): string {
  return n.toLocaleString('id-ID')
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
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
