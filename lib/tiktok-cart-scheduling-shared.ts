import type { AccountDeviceSlotSummary } from './device-slot-types'
import type { TikTokCartStatus } from './api-accounts'

export const DEFAULT_TIKTOK_ORGANIC_MIN_DAYS = 3
export const DEFAULT_TIKTOK_ORGANIC_MIN_VIEWS = 1_000

export type PendingTikTokCartEligibility =
  | 'ready_to_schedule'
  | 'account_unreviewed'
  | 'account_not_ready'
  | 'no_device_slot'
  | 'device_session_issue'
  | 'missing_post_url'

export type TikTokOrganicMaturityStatus = 'mature' | 'warming'

export type TikTokOrganicMaturityReason =
  | 'age_and_views'
  | 'age_reached'
  | 'views_reached'
  | 'warming'

export interface TikTokOrganicMaturityEvaluation {
  status: TikTokOrganicMaturityStatus
  reason: TikTokOrganicMaturityReason
  ageReached: boolean
  viewsReached: boolean
  daysUntilMature: number
}

export interface PendingTikTokCartItem {
  unggahanId: string
  contentId: string
  contentCode: string | null
  linkUpload: string
  uploadedAt: string
  daysSinceUpload: number
  views: number | null
  organicMaturity: TikTokOrganicMaturityStatus
  organicMaturityReason: TikTokOrganicMaturityReason
  daysUntilMature: number
  accountId: string
  accountUsername: string
  tiktokCartStatus: TikTokCartStatus
  deviceSlot: AccountDeviceSlotSummary | null
  products: Array<{ id: string; name: string; inCart: boolean }>
  activeJob: {
    id: string
    status: string
    scheduledAt: string
    failureCode: string | null
    failureMessage: string | null
    failureScreenshotKey: string | null
  } | null
  eligibility: PendingTikTokCartEligibility
}

export interface BatchScheduleTikTokCartItemResult {
  unggahanId: string
  jobId: string
  scheduledAt: string
  deviceName: string
}

export interface BatchScheduleTikTokCartSkippedItem {
  unggahanId: string
  error: string
}

export interface BatchScheduleTikTokCartResult {
  ok: boolean
  scheduled: BatchScheduleTikTokCartItemResult[]
  skipped: BatchScheduleTikTokCartSkippedItem[]
  error?: string
  statusCode?: number
}

/** Extract non-negative finite views count from denormalized `unggahans.latestMetrics` JSON. */
export function extractLatestViews(latestMetrics: unknown): number | null {
  if (!latestMetrics || typeof latestMetrics !== 'object') return null
  const views = (latestMetrics as { views?: unknown }).views
  if (typeof views !== 'number' || !Number.isFinite(views) || views < 0) return null
  return Math.floor(views)
}

/**
 * Evaluate whether an organic TikTok upload is ready for yellow cart attachment:
 * mature once upload age reaches `minDays` (default H+3) OR views reach `minViews` (default 1,000).
 */
export function evaluateTikTokOrganicMaturity(
  input: { daysSinceUpload: number; views: number | null },
  thresholds?: { minDays?: number; minViews?: number },
): TikTokOrganicMaturityEvaluation {
  const minDays = Math.max(0, Math.trunc(thresholds?.minDays ?? DEFAULT_TIKTOK_ORGANIC_MIN_DAYS))
  const minViews = Math.max(0, Math.trunc(thresholds?.minViews ?? DEFAULT_TIKTOK_ORGANIC_MIN_VIEWS))
  const days = Math.max(0, Math.floor(input.daysSinceUpload))
  const ageReached = days >= minDays
  const viewsReached = input.views !== null && input.views >= minViews

  if (ageReached && viewsReached) {
    return {
      status: 'mature',
      reason: 'age_and_views',
      ageReached: true,
      viewsReached: true,
      daysUntilMature: 0,
    }
  }
  if (ageReached) {
    return {
      status: 'mature',
      reason: 'age_reached',
      ageReached: true,
      viewsReached: false,
      daysUntilMature: 0,
    }
  }
  if (viewsReached) {
    return {
      status: 'mature',
      reason: 'views_reached',
      ageReached: false,
      viewsReached: true,
      daysUntilMature: 0,
    }
  }
  return {
    status: 'warming',
    reason: 'warming',
    ageReached: false,
    viewsReached: false,
    daysUntilMature: Math.max(1, minDays - days),
  }
}

/**
 * Order TikTok cart candidates for batch scheduling so mature, oldest, and highest-view
 * organic videos claim the earliest collision-free HP slots.
 */
export function sortPendingTikTokCartForBatch(
  items: readonly PendingTikTokCartItem[],
): PendingTikTokCartItem[] {
  return [...items].sort((a, b) => {
    const matureRank = (a.organicMaturity === 'mature' ? 0 : 1) - (b.organicMaturity === 'mature' ? 0 : 1)
    if (matureRank !== 0) return matureRank
    if (b.daysSinceUpload !== a.daysSinceUpload) return b.daysSinceUpload - a.daysSinceUpload
    const viewsDiff = (b.views ?? -1) - (a.views ?? -1)
    if (viewsDiff !== 0) return viewsDiff
    const uploadDiff = a.uploadedAt.localeCompare(b.uploadedAt)
    if (uploadDiff !== 0) return uploadDiff
    return a.unggahanId.localeCompare(b.unggahanId)
  })
}
