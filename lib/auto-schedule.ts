import { businessDateToday } from './day-window'
import type { PostnifyClient, PostnifySubmitResult } from './postnify'
import { renderCaption } from './settings'

/**
 * Auto Schedule queue rules — pure.
 *
 * The engine is INJECTED (see `PostnifyClientLike`), so nothing here touches
 * the network, the DOM, or the database. That is the one seam the spec agreed
 * for this feature, and it is what makes these rules testable without
 * standing up a server.
 *
 * Vocabulary follows CONTEXT.md: an **Antrean Auto Schedule** row is NOT an
 * Unggahan. It becomes one only after the engine reports the post is out AND
 * hands back its public URL.
 */

/**
 * Target platforms for Auto Schedule. One constant, so adding or removing one
 * is a one-line change rather than a hunt through the rules.
 *
 * `shopee` is here because the queue must show it — but it is NOT served by the
 * API engine (see `isApiServable`): Shopee uploads only work from the mobile
 * app, so they go through a device instead (ADR-0022).
 */
export const AUTO_SCHEDULE_PLATFORMS = ['threads', 'facebook', 'shopee'] as const
export type AutoSchedulePlatform = (typeof AUTO_SCHEDULE_PLATFORMS)[number]

/**
 * The fixed left-to-right order the platform chips are laid out in — the source
 * platform included, because a chip column that silently gained a platform
 * would move every other column.
 *
 * `tiktok` leads because it is where a Content starts (see `SOURCE_PLATFORM` in
 * `lib/queue-build.ts`): it is the source, never a target, so it has no queue
 * row of its own and is rendered from the Content's TikTok Unggahan instead.
 *
 * Single source of truth: the queue grouping sorts by this and the card renders
 * from it, so the two cannot drift and give a different column order.
 */
export const PLATFORM_CHIP_ORDER = ['tiktok', 'shopee', 'threads', 'facebook'] as const

/**
 * Platforms the API engine can actually post to right now.
 *
 * Separate from AUTO_SCHEDULE_PLATFORMS on purpose. The queue shows work for
 * every target platform, but only these may be handed to the API: sending a
 * Shopee row there would fail — or worse, succeed at posting to the wrong
 * place. The page uses this to disable approval instead of failing at submit
 * time, which is what ADR-0022's "three engine classes" means in code.
 */
export const API_SERVABLE_PLATFORMS = ['threads', 'facebook'] as const

export function isApiServable(platform: string): boolean {
  return (API_SERVABLE_PLATFORMS as readonly string[]).includes(platform)
}

/** Lifecycle agreed in the spec: approve → in flight → out (or failed, retryable). */
export const QUEUE_STATUSES = ['pending', 'progress', 'completed', 'failed'] as const
export type QueueStatus = (typeof QUEUE_STATUSES)[number]

/** The engine reports these; only these two have been observed (findings, 2026-09-04). */
const ENGINE_PUBLISHED = 'PUBLISHED'
const ENGINE_QUEUED = 'QUEUE'

/** The subset of the Postnify client these rules need. Keeps fakes small. */
export type PostnifyClientLike = Pick<PostnifyClient, 'submitPost' | 'fetchPostState'> &
  Partial<Pick<PostnifyClient, 'listIntegrations'>>

export interface QueueAccount {
  id: string
  username: string
  platform: string
}

/** Everything the rules need to decide what a Content still owes. */
export interface QueueCandidate {
  contentId: string
  contentCode: string | null
  /** All products the Content features, in order — not the single-brand set. */
  productNames: string[]
  productIds: string[]
  /** Effective link of the PRIMARY product, already resolved. */
  primaryLink: string
  captionTemplate: string
  /** The Akun the Content was published from on the source platform. */
  sourceAccount: QueueAccount | null
  /** Every Akun in the registry; the target is matched from these. */
  accounts: QueueAccount[]
  /** Platforms this Content already has an Unggahan for. */
  existingPlatforms: string[]
  /** Business date (YYYY-MM-DD) used as the default schedule date. */
  today?: string
}

export interface QueueRow {
  contentId: string
  platform: AutoSchedulePlatform
  /** Stored explicitly, not re-derived — usernames change, history must not. */
  accountId: string
  caption: string
  productIds: string[]
  /** Business date (YYYY-MM-DD). */
  scheduledFor: string
  status: QueueStatus
  /** Engine-side post id, set once submitted. */
  externalPostId: string | null
  /** Public URL, set only when the engine confirms the post is out. */
  publishedUrl: string | null
  failureReason: string | null
}

/**
 * True when a row has everything an Unggahan needs.
 *
 * Kept separate from `status` because `completed` alone is not enough: the
 * engine can report PUBLISHED without a URL on some platforms, and the
 * Unggahan link column is NOT NULL. Recording without a URL would put a lie
 * in the record.
 */
export function readyToRecord(row: QueueRow): boolean {
  return row.status === 'completed' && row.publishedUrl !== null && row.publishedUrl !== ''
}

/** Same username across platforms = same identity. See ADR-0021 for the caveat. */
function sameIdentity(a: QueueAccount, b: QueueAccount): boolean {
  return a.username.trim().toLowerCase() === b.username.trim().toLowerCase()
}

/**
 * Derive the rows a Content still owes.
 *
 * A row appears for each target platform that has an account sharing the
 * source account's username and does not already carry an Unggahan.
 */
export function buildQueue(candidates: QueueCandidate[]): QueueRow[] {
  const rows: QueueRow[] = []
  for (const candidate of candidates) {
    // Without a TikTok Unggahan there is nothing to copy — and this is the one
    // condition the system can actually see.
    if (!candidate.existingPlatforms.includes('tiktok')) continue
    if (!candidate.sourceAccount) continue

    const scheduledFor = candidate.today ?? businessDateToday()
    const caption = renderCaption(candidate.captionTemplate, candidate.productNames, candidate.primaryLink)

    for (const platform of AUTO_SCHEDULE_PLATFORMS) {
      // The source platform is never a target, stated outright. Relying on
      // `existingPlatforms` alone would only be correct by accident: the row
      // would be skipped because the Content happens to already have an
      // Unggahan there, not because copying back onto the source is forbidden.
      if (platform === candidate.sourceAccount.platform) continue
      if (candidate.existingPlatforms.includes(platform)) continue
      // ONE account per platform, chosen deterministically.
      //
      // The registry can hold two Akun for the same platform and username (two
      // Threads rows, say). `.find()` on an unordered array picked whichever
      // the database happened to return first, so two builds could choose two
      // different accounts — which is how one Content ended up with two Threads
      // rows. Sorting by id makes the same input always yield the same account.
      const target = candidate.accounts
        .filter((account) => account.platform === platform && sameIdentity(account, candidate.sourceAccount!))
        .sort((a, b) => a.id.localeCompare(b.id))[0]
      if (!target) continue
      rows.push({
        contentId: candidate.contentId,
        platform,
        accountId: target.id,
        caption,
        productIds: [...candidate.productIds],
        scheduledFor,
        status: 'pending',
        externalPostId: null,
        publishedUrl: null,
        failureReason: null,
      })
    }
  }
  return rows
}

export interface ApproveDeps {
  client: PostnifyClientLike
  /**
   * Resolve an Akun to its engine integration id. Injected because that mapping
   * lives on the Akun row (tiket 03) — these rules must not read the database.
   */
  accountIntegrationId: (accountId: string) => string | null
  /** ISO timestamp for the engine. Defaults to now. */
  nowIso?: () => string
}

/**
 * Submit the given rows and record the outcome per row.
 *
 * Approving IS submitting — there is no separate "approved" state, so a row
 * goes straight from pending (or failed, on retry) to progress. Rows that are
 * already in flight or done are left alone rather than submitted twice.
 */
export async function approveRows(rows: QueueRow[], deps: ApproveDeps): Promise<QueueRow[]> {
  const { client, accountIntegrationId, nowIso = () => new Date().toISOString() } = deps
  const results: QueueRow[] = []

  for (const row of rows) {
    if (row.status !== 'pending' && row.status !== 'failed') {
      results.push(row)
      continue
    }
    // Refuse platforms the API engine cannot post to (ADR-0022). Without this
    // a Shopee row would be handed to Postnify — which does not support Shopee
    // at all — and fail at submit time with a confusing message, or land in
    // the wrong place if support were ever added.
    if (!isApiServable(row.platform)) {
      results.push({
        ...row,
        status: 'failed',
        failureReason: `${row.platform} belum bisa diposting otomatis — unggah manual lalu laporkan`,
      })
      continue
    }
    const integrationId = accountIntegrationId(row.accountId)
    if (!integrationId) {
      results.push({ ...row, status: 'failed', failureReason: 'Akun belum terhubung ke mesin posting' })
      continue
    }
    try {
      const submitted: PostnifySubmitResult = await client.submitPost({
        integrationId,
        content: row.caption,
        scheduledAt: nowIso(),
      })
      results.push({
        ...row,
        status: 'progress',
        externalPostId: submitted.postId,
        failureReason: null,
      })
    } catch (error) {
      results.push({ ...row, status: 'failed', failureReason: errorMessage(error) })
    }
  }
  return results
}

/**
 * Ask the engine what became of the in-flight rows.
 *
 * Only rows in `progress` are polled — pending rows were never submitted and
 * completed/failed rows need no further work.
 */
export async function syncRows(rows: QueueRow[], deps: { client: PostnifyClientLike }): Promise<QueueRow[]> {
  const results: QueueRow[] = []

  for (const row of rows) {
    if (row.status !== 'progress' || !row.externalPostId) {
      results.push(row)
      continue
    }
    try {
      const state = await deps.client.fetchPostState(row.externalPostId)
      if (!state) {
        results.push({ ...row, status: 'failed', failureReason: 'Post tidak ditemukan lagi di mesin posting' })
        continue
      }
      if (state.state === ENGINE_QUEUED) {
        results.push(row)
        continue
      }
      // PUBLISHED is not enough on its own — the URL is what lets an Unggahan
      // exist at all, so a post that is out but not yet resolvable stays in
      // flight until the engine can name it.
      if (state.state === ENGINE_PUBLISHED && state.releaseURL) {
        results.push({ ...row, status: 'completed', publishedUrl: state.releaseURL, failureReason: null })
        continue
      }
      results.push(row)
    } catch (error) {
      results.push({ ...row, status: 'failed', failureReason: errorMessage(error) })
    }
  }
  return results
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
