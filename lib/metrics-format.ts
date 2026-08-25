import { format, formatDistanceToNowStrict } from 'date-fns'
import { id as localeId } from 'date-fns/locale'

/** Human labels for metric keys the agent/staff may report. Unknown keys fall back to themselves. */
export const METRIC_LABELS: Record<string, string> = {
  views: 'Views',
  reach: 'Reach',
  impressions: 'Impresi',
  plays: 'Play',
  likes: 'Like',
  comments: 'Komentar',
  shares: 'Share',
  saves: 'Save',
  klikEtalase: 'Klik Etalase',
  sales: 'Sales',
  revenue: 'Revenue',
}

/** Preferred display order; unknown keys follow alphabetically. */
const METRIC_ORDER = [
  'views',
  'reach',
  'impressions',
  'plays',
  'likes',
  'comments',
  'shares',
  'saves',
  'klikEtalase',
  'sales',
  'revenue',
]

export function orderedMetricKeys(metrics: Record<string, number>): string[] {
  const known = METRIC_ORDER.filter((key) => key in metrics)
  const extra = Object.keys(metrics)
    .filter((key) => !METRIC_ORDER.includes(key))
    .sort()
  return [...known, ...extra]
}

const compactCount = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 })

/** Revenue renders as Rupiah; everything else as a compact Indonesian count. */
export function formatMetricValue(key: string, value: number): string {
  if (key === 'revenue') {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(value)
  }
  return compactCount.format(value)
}

export function formatDeltaValue(value: number): string {
  return compactCount.format(Math.abs(value))
}

export function metricLabel(key: string): string {
  return METRIC_LABELS[key] ?? key
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return formatDistanceToNowStrict(date, { addSuffix: true, locale: localeId })
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return format(date, 'd MMM yyyy HH:mm', { locale: localeId })
}
