import { businessDateToday } from './day-window'
import type { AutomateToolClient, AutomateToolSubmitResult } from './automate-tools/types'
import { autoPublishablePlatforms } from './automate-tools/metadata'
import { renderCaption } from './settings'

/**
 * Auto Schedule queue rules — pure.
 *
 * The engine is INJECTED (see `EngineClientLike`), so nothing here touches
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
/**
 * The platform a Content is copied FROM, and therefore never a target.
 *
 * Named here rather than imported from `queue-build`, which imports THIS module
 * for the rules — a back-reference would make the dependency circular.
 */
export const SOURCE_PLATFORM = 'tiktok'

export const AUTO_SCHEDULE_PLATFORMS = ['threads', 'facebook', 'instagram', 'shopee'] as const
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
export const PLATFORM_CHIP_ORDER = ['tiktok', 'shopee', 'instagram', 'threads', 'facebook'] as const

/**
 * Platforms the API engine can actually post to right now.
 *
 * DERIVED from the registry (ADR-0035), so a new engine's capabilities arrive
 * here without anyone editing this file. It is still exported rather than
 * inlined because the queue's own tests and several rules read it.
 *
 * Separate from AUTO_SCHEDULE_PLATFORMS on purpose. The queue shows work for
 * every target platform, but only these may be handed to an engine: sending a
 * Shopee row there would fail — or worse, succeed at posting to the wrong
 * place. The page uses this to disable approval instead of failing at submit
 * time, which is what ADR-0022's "three engine classes" means in code.
 *
 * This is the union of every provider's `autoPublishablePlatforms`, which is
 * narrower than what the engines can address: PostNify holds TikTok
 * integrations, but posting there still needs a cart and music picked at
 * upload time, so those rows stay manual until a browser engine exists.
 */
export const API_SERVABLE_PLATFORMS: readonly string[] = autoPublishablePlatforms()

export function isApiServable(platform: string): boolean {
  return API_SERVABLE_PLATFORMS.includes(platform)
}

/** Lifecycle agreed in the spec: approve → in flight → out (or failed, retryable). */
export const QUEUE_STATUSES = ['pending', 'progress', 'completed', 'failed'] as const
export type QueueStatus = (typeof QUEUE_STATUSES)[number]

/** The subset of an engine client these rules need. Keeps fakes small. */
export type EngineClientLike = Pick<AutomateToolClient, 'submitPost' | 'fetchPostState'>

export interface QueueAccount {
  id: string
  username: string
  platform: string
  /** Optional shared cross-platform identity name (falls back to `username` when unset). */
  groupName?: string | null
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
  /**
   * The handle the Content posts as on EVERY platform (2026-09-26).
   *
   * This — not `sourceAccount.username` — is what targets are matched
   * against. The two are the same only when the TikTok account already carried
   * the right name, and they are routinely NOT the same: a Content published
   * from `@livoudummy` on TikTok, whose Threads account is `@livou.dummy`,
   * matched nothing and grew no queue rows at all — so the Comment step it
   * already owed had no row, and no Post button to record it with.
   */
  identityUsername: string | null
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

/**
 * The same NAME, written the way two platforms write the same handle.
 *
 * Platforms disagree on the `@`: Threads and Instagram store it
 * (`@livougroup`), TikTok and Shopee do not (`livougroup`). Comparing the raw
 * strings made those two look like different identities for what is obviously
 * one account, so a Content could never match a target whose platform had a
 * different convention (2026-09-26).
 */
export function normalizeUsername(username: string): string {
  return username.trim().replace(/^@+/, '').toLowerCase()
}

/**
 * Canonical cross-platform identity key for an Akun row.
 * Uses `groupName` when set so platforms with slightly different handles
 * (e.g. `@livou.daily` on IG, `@livoudaily.id` on TikTok, `Livou Daily` on FB)
 * unify cleanly under one account identity; falls back to `username` for legacy rows.
 */
export function accountIdentityKey(account: {
  username: string
  groupName?: string | null
}): string {
  const raw = account.groupName?.trim() ? account.groupName : account.username
  return normalizeUsername(raw)
}

/**
 * Human-readable display label for an account group: preserves custom `groupName`
 * casing when set, otherwise renders `@username`.
 */
export function accountGroupLabel(account: {
  username: string
  groupName?: string | null
}): string {
  const group = account.groupName?.trim()
  if (group) return group
  const trimmed = account.username.trim()
  if (!trimmed) return ''
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`
}

/**
 * Derive the rows a Content still owes.
 *
 * A row appears for each target platform that has an account sharing the
 * source account's username and does not already carry an Unggahan.
 */
/**
 * The Akun a Content copies to on `platform`, or nothing when no Akun shares
 * the source identity there.
 *
 * ONE account per platform, chosen deterministically. The registry can hold
 * two Akun for the same platform and username (two Threads rows, say).
 * `.find()` on an unordered array picked whichever the database happened to
 * return first, so two builds could choose two different accounts — which is
 * how one Content ended up with two Threads rows. Sorting by id makes the same
 * input always yield the same account.
 *
 * Shared with `reconcileQueueRows` on purpose: a stored row and a fresh build
 * must resolve to the SAME account, or a rebuild would "fix" a row by moving
 * it to whichever one they each happened to prefer.
 */
export function pickQueueTargetFor(candidate: QueueCandidate, platform: string): QueueAccount | undefined {
  const identity = candidate.identityUsername?.trim()
  if (!identity) return undefined
  const wanted = normalizeUsername(identity)
  return candidate.accounts
    .filter((account) => account.platform === platform && accountIdentityKey(account) === wanted)
    .sort((a, b) => a.id.localeCompare(b.id))[0]
}

/** Which platforms a Content is still allowed to grow a row on, source excluded. */
function targetablePlatforms(candidate: QueueCandidate): AutoSchedulePlatform[] {
  // The source platform is never a target, stated outright. Relying on
  // `existingPlatforms` alone would only be correct by accident: the row would
  // be skipped because the Content happens to already have an Unggahan there,
  // not because copying back onto the source is forbidden.
  // `AUTO_SCHEDULE_PLATFORMS` already excludes the source by construction, so
  // nothing has to filter it out here — the type says so too.
  return AUTO_SCHEDULE_PLATFORMS.filter((platform) => !candidate.existingPlatforms.includes(platform))
}

/**
 * Which target platforms have an Akun carrying the given identity, keyed by
 * platform.
 *
 * The question the left-hand chips could not answer: "is this platform waiting
 * for work, or is it waiting for somebody to REGISTER an account?" Those read
 * identically without it — a missing queue row is the shape of both, and the
 * Workspace payload carried only the rows themselves.
 *
 * The identity is a USERNAME, not a row: the registry's uniqueness is
 * (platform, username), so the same name is legitimately four rows on four
 * platforms, and one Content asks all four the same question. That is why this
 * no longer goes through the TikTok source account (2026-09-26) — TikTok is a
 * peer here, not a gate.
 *
 * With no identity chosen yet, nothing is available: there is no name to look
 * for, and reporting otherwise would promise a row that cannot be built.
 */
export function platformAccountAvailability(
  accounts: readonly QueueAccount[],
  identity: { username: string } | null,
): Record<(typeof PLATFORM_CHIP_ORDER)[number], boolean> {
  const result = { tiktok: false, shopee: false, instagram: false, threads: false, facebook: false }
  if (!identity || identity.username.trim() === '') return result
  const wanted = normalizeUsername(identity.username)
  for (const platform of PLATFORM_CHIP_ORDER) {
    result[platform] = accounts.some(
      (account) => account.platform === platform && accountIdentityKey(account) === wanted,
    )
  }

  return result
}

export function buildQueue(candidates: QueueCandidate[]): QueueRow[] {
  const rows: QueueRow[] = []
  for (const candidate of candidates) {
    const platforms = targetablePlatforms(candidate)
    if (platforms.length === 0) continue

    const scheduledFor = candidate.today ?? businessDateToday()
    const caption = renderCaption(candidate.captionTemplate, candidate.productNames, candidate.primaryLink)

    for (const platform of platforms) {
      const target = pickQueueTargetFor(candidate, platform)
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

/** A stored row nothing has been recorded against yet — see `reconcileQueueRows`. */
export interface ReconcilableQueueRow {
  id: string
  contentId: string
  platform: string
  accountId: string
}

export type QueueReconcileAction =
  | { kind: 'repoint'; id: string; accountId: string }
  | { kind: 'delete'; id: string }

/**
 * Bring stored rows in line with what `buildQueue` would choose NOW.
 *
 * The build only ever inserts (`upsertQueueRows` skips anything already there),
 * so a row written under an older identity survived forever: copy a Content
 * while the source Akun was `LivouGroup Default`, switch the source to
 * `sliceoflivou`, and the Shopee row keeps naming the retired identity while
 * the panel credits that platform with a name that no longer matches. Adding
 * the matching Akun did not help either — the stale row still sat there, and a
 * fresh build would have INSERTED A SECOND ROW beside it, because the dedupe
 * key includes `accountId`.
 *
 * Only rows the caller says are untouched are reconciled: rewriting
 * `accountId` under a row that already attempted something would move history
 * onto a different identity, and preserving that history is the whole reason
 * the id is stored instead of re-deriving from the username.
 *
 * Runs BEFORE the insert, never after — otherwise the insert lands first and
 * the row it just added becomes the one reconciled.
 */
export function reconcileQueueRows(
  stored: ReconcilableQueueRow[],
  candidates: QueueCandidate[],
): QueueReconcileAction[] {
  const actions: QueueReconcileAction[] = []
  for (const candidate of candidates) {
    for (const platform of targetablePlatforms(candidate)) {
      const matches = stored.filter(
        (row) => row.contentId === candidate.contentId && row.platform === platform,
      )
      if (matches.length === 0) continue
      const target = pickQueueTargetFor(candidate, platform)
      for (const row of matches) {
        // No Akun shares the source identity on this platform, so the row names
        // one that can never post this Content. Deleting it is what lets the
        // panel say "No Account" instead of crediting the platform wrongly.
        if (!target) actions.push({ kind: 'delete', id: row.id })
        else if (target.id !== row.accountId) actions.push({ kind: 'repoint', id: row.id, accountId: target.id })
      }
    }
  }
  return actions
}

/** A stored queue row, in the few fields the orphan rules read. */
export interface StoredQueueRow {
  id: string
  accountId: string
  platform: string
  status: QueueStatus
}

/** One Akun as the orphan rules see it. `archived` is carried, not filtered. */
export interface QueueAccountRef {
  id: string
  archived: boolean
}

/**
 * Stored queue rows that no longer have a live Akun behind them.
 *
 * `buildQueue` already refuses to CREATE a row for an archived Akun, but it
 * only ever inserts — so a row born before its Akun was archived stays in the
 * queue for good, naming an identity the registry no longer shows. This is the
 * other half of that rule.
 *
 * Only rows with NOTHING RECORDED are removed. Everything else is kept, and
 * each exclusion is for its own reason:
 *
 * - `completed` — HISTORY. A finished target's stages are the ONLY record of
 *   which steps were done. An Unggahan proves the main post went out; it says
 *   nothing about the self-comment, so deleting the row would make "posting
 *   done, comment owed" indistinguishable from "posting done, comment done".
 *   Threads and Facebook owe BOTH steps before they may read `Completed`
 *   (`stagesForPlatform`), and this is the data that decides it.
 * - `progress` — IN FLIGHT. The engine may be holding a real post, and this row
 *   is the only record of it. Archiving an Akun retires an identity; it does not
 *   un-send a post, and `syncRows` still needs the row to learn its outcome.
 * - `pending` / `failed` — genuinely unworkable. Nothing was recorded, and the
 *   identity that would have done it is retired, so the work can never happen.
 *   This is the case the rule exists for: such a row would sit in the panel
 *   naming an account the registry no longer offers, with no way to post it.
 *
 * A row whose Akun is simply MISSING is treated as retired — there is no
 * identity to post through, which is the same practical outcome as archived.
 * A row on a platform the queue no longer targets is also removed, unless it is
 * completed or in flight.
 */
export function findOrphanQueueRows(
  rows: StoredQueueRow[],
  registry: QueueAccountRef[],
): StoredQueueRow[] {
  const byId = new Map(registry.map((account) => [account.id, account]))
  return rows.filter((row) => {
    // History, and the only record of which steps were done. Kept whatever the
    // Akun's state — the work happened, and an archived identity does not
    // un-happen it.
    if (row.status === 'completed') return false
    // In flight: the engine may be holding a real post, and `syncRows` still
    // needs this row to learn what became of it.
    if (row.status === 'progress') return false
    const account = byId.get(row.accountId)
    // Retired, or no longer in the registry at all.
    if (!account || account.archived) return true
    // A live Akun, but a platform the queue no longer targets — the row can
    // never be advanced, so it is an orphan too.
    return !(PLATFORM_CHIP_ORDER as readonly string[]).includes(row.platform)
  })
}

export interface ApproveDeps {
  client: EngineClientLike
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
      const submitted: AutomateToolSubmitResult = await client.submitPost({
        accountId: integrationId,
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
export async function syncRows(rows: QueueRow[], deps: { client: EngineClientLike }): Promise<QueueRow[]> {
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
      if (state.status === 'queued') {
        results.push(row)
        continue
      }
      // 'published' is not enough on its own — the URL is what lets an Unggahan
      // exist at all, so a post that is out but not yet resolvable stays in
      // flight until the engine can name it.
      if (state.status === 'published' && state.releaseUrl) {
        results.push({ ...row, status: 'completed', publishedUrl: state.releaseUrl, failureReason: null })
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
