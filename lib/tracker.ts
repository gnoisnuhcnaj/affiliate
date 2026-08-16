import { formatCount } from './format'
import { METRIC_KEYS, type TargetSnapshot } from '@/db/schema'

/** Posting row as consumed by tracker UI components (server or client). */
export interface TrackerPosting {
  id: string
  collectionId: string
  accountId: string
  targetPostUrl: string
  commentPermalink: string
  captionUsed: string
  postedAt: string
  targetSnapshot: TargetSnapshot | null
}

export type TrackerAccountStatus = 'active' | 'paused'

export interface TrackerAccount {
  id: string
  username: string
  status: TrackerAccountStatus
}

const METRIC_LABELS: Record<(typeof METRIC_KEYS)[number], string> = {
  likes: 'suka',
  replies: 'balasan',
  reposts: 'repost',
  quotes: 'kutipan',
}

/** Render-ready metric parts, e.g. ["1.500 suka", "340 balasan"]. Only keys present are included. */
export function formatMetricParts(metrics: TargetSnapshot['metrics'] | undefined): string[] {
  if (!metrics) return []
  return METRIC_KEYS.flatMap((key) =>
    metrics[key] !== undefined ? [`${formatCount(metrics[key])} ${METRIC_LABELS[key]}`] : [],
  )
}

/** Build the tracker URL with the given filter/view params; `view` is omitted for the default table view. */
export function trackerHref(params: {
  collection?: string
  account?: string
  from?: string
  to?: string
  view?: string
}): string {
  const sp = new URLSearchParams()
  if (params.collection) sp.set('collection', params.collection)
  if (params.account) sp.set('account', params.account)
  if (params.from) sp.set('from', params.from)
  if (params.to) sp.set('to', params.to)
  if (params.view === 'kanban') sp.set('view', 'kanban')
  const qs = sp.toString()
  return qs ? `/tracker?${qs}` : '/tracker'
}
