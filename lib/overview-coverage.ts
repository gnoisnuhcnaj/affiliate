import { accountIdentityKey, normalizeUsername, PLATFORM_CHIP_ORDER } from './auto-schedule'

export const OVERVIEW_COVERAGE_PLATFORMS = PLATFORM_CHIP_ORDER
export type CoveragePlatform = (typeof OVERVIEW_COVERAGE_PLATFORMS)[number]
export type CoverageState = 'published' | 'pending' | 'progress' | 'issues' | 'noAccount'

export interface OverviewCoveragePlatform {
  platform: CoveragePlatform
  label: string
  published: number
  pending: number
  progress: number
  issues: number
  noAccount: number
  unpublished: number
}

export interface OverviewCoverageItem {
  id: string
  code: string
  states: Record<CoveragePlatform, CoverageState>
}

export interface OverviewCoverage {
  totalContents: number
  unpublishedContentCount: number
  unpublishedTargetCount: number
  byPlatform: OverviewCoveragePlatform[]
  items: OverviewCoverageItem[]
}

export interface CoverageContent {
  id: string
  contentCode: string | null
  accountUsername: string | null
}

export interface CoverageAccount {
  platform: string
  username: string
  groupName?: string | null
}

export interface CoverageUpload {
  contentId: string
  platform: string
}

export interface CoverageQueueWithStage {
  contentId: string
  platform: string
  status: string
  id: string
  mainStageStatus: string | null
}

const PLATFORM_LABELS: Record<CoveragePlatform, string> = {
  tiktok: 'TikTok',
  shopee: 'Shopee',
  instagram: 'Instagram',
  threads: 'Threads',
  facebook: 'Facebook',
}

export function buildOverviewCoverage(input: {
  contents: readonly CoverageContent[]
  accounts: readonly CoverageAccount[]
  uploads: readonly CoverageUpload[]
  queues: readonly CoverageQueueWithStage[]
}): OverviewCoverage {
  const activeAccountPairs = new Set(
    input.accounts.map((account) => `${account.platform}\u0000${accountIdentityKey(account)}`),
  )
  const uploadPairs = new Set(input.uploads.map((upload) => `${upload.contentId}\u0000${upload.platform}`))
  const queueByTarget = new Map<string, CoverageQueueWithStage>()
  for (const queue of input.queues) {
    const key = `${queue.contentId}\u0000${queue.platform}`
    const previous = queueByTarget.get(key)
    if (!previous || queuePriority(queue) > queuePriority(previous)) queueByTarget.set(key, queue)
  }

  const items: OverviewCoverageItem[] = input.contents.map((content) => {
    const username = content.accountUsername ? normalizeUsername(content.accountUsername) : ''
    const states = Object.fromEntries(OVERVIEW_COVERAGE_PLATFORMS.map((platform) => {
      const key = `${content.id}\u0000${platform}`
      if (uploadPairs.has(key)) return [platform, 'published']

      const queue = queueByTarget.get(key)
      if (queue) {
        const state = queueCoverageState(queue)
        if (state === 'issues' || state === 'progress') return [platform, state]
        return [
          platform,
          username && activeAccountPairs.has(`${platform}\u0000${username}`) ? 'pending' : 'noAccount',
        ]
      }

      if (!username || !activeAccountPairs.has(`${platform}\u0000${username}`)) return [platform, 'noAccount']
      return [platform, 'pending']
    })) as Record<CoveragePlatform, CoverageState>

    return { id: content.id, code: content.contentCode ?? content.id, states }
  })

  const byPlatform = OVERVIEW_COVERAGE_PLATFORMS.map((platform) => {
    const counts = { published: 0, pending: 0, progress: 0, issues: 0, noAccount: 0 }
    for (const item of items) counts[item.states[platform]] += 1
    const unpublished = counts.pending + counts.progress + counts.issues + counts.noAccount
    return { platform, label: PLATFORM_LABELS[platform], ...counts, unpublished }
  })
  const unpublishedContentCount = items.filter((item) =>
    OVERVIEW_COVERAGE_PLATFORMS.some((platform) => item.states[platform] !== 'published'),
  ).length

  return {
    totalContents: items.length,
    unpublishedContentCount,
    unpublishedTargetCount: byPlatform.reduce((total, platform) => total + platform.unpublished, 0),
    byPlatform,
    items,
  }
}

function queueCoverageState(queue: CoverageQueueWithStage): 'issues' | 'progress' | 'pending' {
  const status = queue.mainStageStatus ?? queue.status
  if (status === 'failed' || status === 'unknown' || status === 'completed') return 'issues'
  if (status === 'submitting' || status === 'progress') return 'progress'
  return 'pending'
}

function queuePriority(queue: CoverageQueueWithStage): number {
  const state = queueCoverageState(queue)
  if (state === 'issues') return 3
  if (state === 'progress') return 2
  return 1
}
