import { parseManualTime } from './wib-time'

/**
 * Compares posts fairly: a video of two hours old and one of two weeks old only say something
 * next to each other at the same age. Pure functions, shared by the server and the browser.
 */

/** Ages (in days) at which posts are compared, and how far off a measurement may be. */
const CHECKPOINTS = [
  { day: 1, tolerance: 0.5 },
  { day: 3, tolerance: 1 },
  { day: 7, tolerance: 2 },
  { day: 30, tolerance: 5 },
] as const

export type CheckpointDay = (typeof CHECKPOINTS)[number]['day']
export const CHECKPOINT_DAYS: readonly CheckpointDay[] = CHECKPOINTS.map(({ day }) => day)

type Metrics = Record<string, number>

export interface MeasuredPost {
  id: string
  platform: string
  accountId: string
  uploadedAt: string
  checkpoints: Partial<Record<CheckpointDay, Metrics>>
}

const DAY_MS = 24 * 60 * 60_000
/** Fewer comparable posts than this say more about chance than about "usual". */
export const MIN_PEERS = 3
/** Older work of an account that has grown since would make everything look good. */
const MAX_PEERS = 20
const ABOVE = 1.5
const BELOW = 1 / ABOVE

export function uploadedAtMs(value: string): number {
  return Date.parse(parseManualTime(value)?.iso ?? '')
}

/** The measurement closest to each age, or nothing when none was taken around that time. */
export function pickCheckpoints(
  uploadedAt: string,
  snapshots: readonly { metrics: Metrics; measuredAt: string }[],
): MeasuredPost['checkpoints'] {
  const start = uploadedAtMs(uploadedAt)
  const picked: MeasuredPost['checkpoints'] = {}
  if (!Number.isFinite(start)) return picked
  for (const { day, tolerance } of CHECKPOINTS) {
    let closest: number = tolerance
    for (const snapshot of snapshots) {
      const distance = Math.abs((Date.parse(snapshot.measuredAt) - start) / DAY_MS - day)
      if (!(distance <= closest)) continue
      closest = distance
      picked[day] = snapshot.metrics
    }
  }
  return picked
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

export type Verdict = 'above' | 'usual' | 'below'

export interface Judgement {
  day: CheckpointDay
  /** What other posts of this account reach at the same age. */
  usual: number
  peers: number
  ratio: number
  verdict: Verdict
}

/** The oldest age this post was measured at, so it is judged on the most complete picture. */
export function latestCheckpoint(post: MeasuredPost, metric: string): CheckpointDay | null {
  return [...CHECKPOINT_DAYS].reverse().find((day) => post.checkpoints[day]?.[metric] !== undefined) ?? null
}

/** Above, below or as usual for this account; null while there is too little to compare with. */
export function judgePost(
  post: MeasuredPost,
  posts: readonly MeasuredPost[],
  metric: string,
  day: CheckpointDay | null = latestCheckpoint(post, metric),
): Judgement | null {
  const value = day === null ? undefined : post.checkpoints[day]?.[metric]
  if (day === null || value === undefined) return null
  const start = uploadedAtMs(post.uploadedAt)
  const distance = (other: MeasuredPost) => Math.abs(uploadedAtMs(other.uploadedAt) - start)
  const peers = posts
    .filter(
      (other) =>
        other.id !== post.id &&
        other.platform === post.platform &&
        other.accountId === post.accountId &&
        other.checkpoints[day]?.[metric] !== undefined,
    )
    .sort((a, b) => distance(a) - distance(b))
    .slice(0, MAX_PEERS)
  const usual = median(peers.map((other) => other.checkpoints[day]?.[metric] ?? 0))
  if (peers.length < MIN_PEERS || !usual) return null
  const ratio = value / usual
  return {
    day,
    usual,
    peers: peers.length,
    ratio,
    verdict: ratio >= ABOVE ? 'above' : ratio <= BELOW ? 'below' : 'usual',
  }
}
