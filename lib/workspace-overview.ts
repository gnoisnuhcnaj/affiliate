import { cartCountIsComplete } from './cart-status'
import type { StageRecord } from './publication-stages'
import type { WorkspacePlatformChip, WorkspaceRow } from './workspace-rows'

/**
 * The Workspace Overview tab (ADR-0096) as pure functions: where one Content
 * stands on every platform, and what is still owed before it is finished.
 *
 * Everything is derived from data the other two tabs already hold, so Overview
 * can never claim something Auto Schedule contradicts.
 */

export type OverviewState =
  | 'posted'
  | 'scheduled'
  | 'working'
  | 'check'
  | 'failed'
  | 'missed'
  | 'cross-post'
  | 'waiting'
  | 'no-account'

export interface OverviewPlatform {
  platform: string
  state: OverviewState
  /** Publication time when posted, planned time when scheduled. */
  at: string | null
  url: string | null
  /** Comment step of a platform that posts its link in a comment. */
  comment: 'owed' | 'failed' | null
}

export interface OverviewStageRow {
  id: string
  platform: string
  stages: Pick<StageRecord, 'kind' | 'status' | 'resultUrl' | 'resultAt' | 'scheduledAt' | 'failureCode'>[]
}

export type OverviewTab = 'auto-schedule' | 'edit'

export interface OverviewTodo {
  key: string
  text: string
  tone: 'problem' | 'normal'
  tab: OverviewTab
}

const PLATFORM_NAMES: Record<string, string> = {
  tiktok: 'TikTok',
  shopee: 'Shopee',
  instagram: 'Instagram',
  threads: 'Threads',
  facebook: 'Facebook',
}

export function platformName(platform: string): string {
  return PLATFORM_NAMES[platform] ?? platform
}

/** One platform can carry several queue rows; the one furthest along speaks. */
function rowFor(rows: readonly OverviewStageRow[], platform: string): OverviewStageRow | undefined {
  const done = (row: OverviewStageRow) => row.stages.filter((stage) => stage.status === 'completed').length
  return rows.filter((row) => row.platform === platform).sort((a, b) => done(b) - done(a))[0]
}

function platformStatus(chip: WorkspacePlatformChip, row: OverviewStageRow | undefined): OverviewPlatform {
  const base = { platform: chip.platform, at: null, url: null, comment: null }
  const main = row?.stages.find((stage) => stage.kind === 'main')
  const comment = row?.stages.find((stage) => stage.kind === 'comment')

  if (main?.status === 'unknown' || comment?.status === 'unknown') return { ...base, state: 'check' }

  if (chip.upload || main?.status === 'completed' || chip.state === 'completed') {
    // Only Facebook owes a comment as a step of its own; Threads sends its
    // reply together with the post, and Instagram never carries a link.
    const commentState = comment?.status === 'failed'
      ? 'failed'
      : chip.platform === 'facebook' && comment?.status === 'pending' ? 'owed' : null
    return {
      platform: chip.platform,
      state: 'posted',
      at: chip.upload?.uploadedAt ?? main?.resultAt ?? null,
      url: chip.upload?.linkUpload || main?.resultUrl || null,
      comment: commentState,
    }
  }
  if (main?.status === 'failed') {
    return { ...base, state: main.failureCode === 'missed_schedule_window' ? 'missed' : 'failed' }
  }
  if (main?.status === 'progress' && main.scheduledAt) return { ...base, state: 'scheduled', at: main.scheduledAt }
  if (main?.status === 'progress' || main?.status === 'submitting') return { ...base, state: 'working' }

  // No stage detail: a View-only reader gets rows without repaired stages.
  if (chip.state === 'failed') return { ...base, state: 'failed' }
  if (chip.state === 'progress') return { ...base, state: 'working' }
  if (chip.state === 'auto-ig') return { ...base, state: 'cross-post' }
  if (chip.state === 'no-account') return { ...base, state: 'no-account' }
  return { ...base, state: 'waiting' }
}

export function buildOverviewPlatforms(
  chips: readonly WorkspacePlatformChip[],
  rows: readonly OverviewStageRow[],
): OverviewPlatform[] {
  return chips.map((chip) => platformStatus(chip, rowFor(rows, chip.platform)))
}

export function buildOverviewTodos({
  row,
  platforms,
  draft,
  tiktokCart,
}: {
  row: Pick<WorkspaceRow, 'accountUsername' | 'products' | 'tiktokCartStatus'>
  platforms: readonly OverviewPlatform[]
  /** Null while the draft is loading: an unread draft is not an empty one. */
  draft: { captionReady: boolean; commentReady: boolean; missingLinks: string[] } | null
  tiktokCart: { productCount: number; cartProductIds: string[]; cartConfirmed: boolean | null } | null
}): OverviewTodo[] {
  const todos: OverviewTodo[] = []
  const add = (key: string, text: string, tab: OverviewTab, tone: OverviewTodo['tone'] = 'normal') =>
    todos.push({ key, text, tab, tone })
  const names = (state: OverviewState) =>
    platforms.filter((item) => item.state === state).map((item) => platformName(item.platform)).join(', ')

  for (const item of platforms) {
    const name = platformName(item.platform)
    if (item.state === 'check') add(`check-${item.platform}`, `Cek hasil ${name} di HP`, 'auto-schedule', 'problem')
    if (item.state === 'failed') add(`failed-${item.platform}`, `${name} gagal tayang`, 'auto-schedule', 'problem')
    if (item.state === 'missed') add(`missed-${item.platform}`, `Jadwal ${name} terlewat`, 'auto-schedule', 'problem')
    if (item.comment === 'failed') add(`comment-${item.platform}`, `Komentar ${name} gagal terkirim`, 'auto-schedule', 'problem')
    if (item.comment === 'owed') add(`comment-${item.platform}`, `Kirim komentar link ${name}`, 'auto-schedule')
  }

  const waiting = names('waiting')
  // Preparation only matters while something is still going out. A platform
  // without an account is out of reach once a handle was chosen on purpose.
  const settled: OverviewState[] = row.accountUsername ? ['posted', 'cross-post', 'no-account'] : ['posted', 'cross-post']
  const unfinished = platforms.some((item) => !settled.includes(item.state))
  // Threads and Facebook carry their links in the comment text.
  const needsComment = platforms.some(
    (item) => (item.platform === 'threads' || item.platform === 'facebook') && (item.state === 'waiting' || item.comment === 'owed'),
  )
  if (unfinished) {
    if (!row.accountUsername) add('account', 'Pilih akun konten', 'auto-schedule')
    if (row.products.length === 0) add('products', 'Tambahkan produk', 'edit')
    if (draft && !draft.captionReady) add('caption', 'Isi caption', 'auto-schedule')
    if (draft && !draft.commentReady && needsComment) add('comment', 'Isi komentar link', 'auto-schedule')
    if (draft && draft.missingLinks.length > 0) {
      add('links', `Daftarkan link affiliate: ${draft.missingLinks.join(', ')}`, 'auto-schedule')
    }
  }
  if (row.accountUsername && waiting) add('schedule', `Jadwalkan ${waiting}`, 'auto-schedule')
  if (
    tiktokCart && tiktokCart.productCount > 0 &&
    row.tiktokCartStatus === 'ready' && !cartCountIsComplete(tiktokCart)
  ) {
    add('cart', 'Pasang keranjang TikTok', 'auto-schedule')
  }
  return todos
}

export interface PlatformPerformance {
  platform: string
  metrics: Record<string, number>
  delta: Record<string, number>
  measuredAt: string | null
}

/**
 * Totals across platforms, per metric key. Providers name things differently
 * (views vs reach), so only identical keys are added together.
 */
export function sumPerformance(items: readonly PlatformPerformance[]): {
  metrics: Record<string, number>
  delta: Record<string, number>
  /** Oldest measurement, so the total never looks fresher than its parts. */
  measuredAt: string | null
} {
  const metrics: Record<string, number> = {}
  const delta: Record<string, number> = {}
  let measuredAt: string | null = null
  for (const item of items) {
    for (const [key, value] of Object.entries(item.metrics)) metrics[key] = (metrics[key] ?? 0) + value
    for (const [key, value] of Object.entries(item.delta)) delta[key] = (delta[key] ?? 0) + value
    if (item.measuredAt && (!measuredAt || item.measuredAt < measuredAt)) measuredAt = item.measuredAt
  }
  return { metrics, delta, measuredAt }
}
