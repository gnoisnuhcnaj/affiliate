import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { accounts, autoScheduleQueue, contentProducts, unggahans } from '@/db/schema'
import { isApiServable, QUEUE_STATUSES, type QueueRow, type QueueStatus } from './auto-schedule'
import { createUnggahan } from './api-unggahan'
import { validateTiktokPublication } from './queue-build'

/**
 * Persistence for the Antrean Auto Schedule (ADR-0021).
 *
 * These functions are the only writers of the queue table. They are
 * deliberately narrow — one function per transition — so the lifecycle has
 * exactly one place to read, and no caller can put a row into a state the
 * rules in `lib/auto-schedule.ts` would not produce.
 */

/**
 * Statuses that still represent work, and so block deleting the Content.
 *
 * 'completed' is excluded: a finished row is history, and counting it would
 * make old Content undeletable forever.
 */
const ACTIVE_STATUSES: QueueStatus[] = QUEUE_STATUSES.filter((s) => s !== 'completed')

export interface QueueRowRecord {
  id: string
  contentId: string
  platform: string
  accountId: string
  caption: string
  /** JSON-encoded product id list — order matters, position 1 is primary. */
  productIds: string[]
  scheduledFor: string
  status: QueueStatus
  externalPostId: string | null
  publishedUrl: string | null
  failureReason: string | null
  unggahanId: string | null
}

/**
 * Store the derived rows, skipping any the Content already has.
 *
 * Re-running the queue build is safe: a row that exists for the same Content ×
 * platform × Akun is left alone rather than reset — otherwise rebuilding would
 * silently discard a caption the user edited or a status they advanced.
 */
export async function upsertQueueRows(db: DbConnection, rows: QueueRow[]): Promise<void> {
  if (rows.length === 0) return
  const existing = await db
    .select({ contentId: autoScheduleQueue.contentId, platform: autoScheduleQueue.platform, accountId: autoScheduleQueue.accountId })
    .from(autoScheduleQueue)

  const seen = new Set(existing.map((r) => `${r.contentId}|${r.platform}|${r.accountId}`))
  const fresh = rows.filter((r) => !seen.has(`${r.contentId}|${r.platform}|${r.accountId}`))
  if (fresh.length === 0) return

  await db.insert(autoScheduleQueue).values(
    fresh.map((r) => ({
      id: nanoid(),
      contentId: r.contentId,
      platform: r.platform,
      accountId: r.accountId,
      caption: r.caption,
      productIds: JSON.stringify(r.productIds),
      scheduledFor: r.scheduledFor,
      status: r.status,
      externalPostId: null,
      publishedUrl: null,
      failureReason: null,
    })),
  )
}

export async function listQueueRows(db: DbConnection): Promise<QueueRowRecord[]> {
  const rows = await db.select().from(autoScheduleQueue)
  return rows.map(toRecord)
}

export async function getQueueRow(db: DbConnection, id: string): Promise<QueueRowRecord | null> {
  const [row] = await db.select().from(autoScheduleQueue).where(eq(autoScheduleQueue.id, id)).limit(1)
  return row ? toRecord(row) : null
}

/** Approve sent the post to the engine; remember the engine's handle for it. */
export async function recordSubmission(db: DbConnection, id: string, externalPostId: string): Promise<void> {
  await db
    .update(autoScheduleQueue)
    .set({ status: 'progress', externalPostId, failureReason: null, updatedAt: new Date().toISOString() })
    .where(eq(autoScheduleQueue.id, id))
}

/**
 * The post is out.
 *
 * `unggahanId` is stored alongside the URL so the hand-off is recorded: it is
 * what stops a retry from creating a second Unggahan for one publication.
 */
export async function recordCompletion(
  db: DbConnection,
  id: string,
  result: { publishedUrl: string; unggahanId: string | null },
): Promise<void> {
  await db
    .update(autoScheduleQueue)
    .set({
      status: 'completed',
      publishedUrl: result.publishedUrl,
      unggahanId: result.unggahanId,
      failureReason: null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(autoScheduleQueue.id, id))
}

/** Keep the row visible with its reason — failures must not disappear. */
export async function recordFailure(db: DbConnection, id: string, reason: string): Promise<void> {
  await db
    .update(autoScheduleQueue)
    .set({ status: 'failed', failureReason: reason, updatedAt: new Date().toISOString() })
    .where(eq(autoScheduleQueue.id, id))
}

export async function deleteQueueRow(db: DbConnection, id: string): Promise<void> {
  await db.delete(autoScheduleQueue).where(eq(autoScheduleQueue.id, id))
}

/**
 * Remove a Content's finished rows so the RESTRICT foreign key does not block
 * its deletion.
 *
 * Callers must have already established that nothing is ACTIVE — this deletes
 * unconditionally, because it exists precisely to clear history, not work.
 */
export async function deleteQueueRowsForContent(db: DbConnection, contentId: string): Promise<void> {
  await db.delete(autoScheduleQueue).where(eq(autoScheduleQueue.contentId, contentId))
}

/**
 * How much unfinished work a Content still has.
 *
 * Used to refuse deletion while a queue is live. Two exclusions, and both
 * matter:
 *
 * - 'completed' rows are history, and counting them would make old Content
 *   undeletable forever.
 * - rows for platforms NO ENGINE can post (Shopee today — ADR-0022) can never
 *   leave the queue on their own. Counting them would be a lock with no way
 *   out: nobody could finish the row and nobody could delete the Content.
 */
export async function countActiveRowsForContent(db: DbConnection, contentId: string): Promise<number> {
  const rows = await db
    .select({ id: autoScheduleQueue.id, platform: autoScheduleQueue.platform })
    .from(autoScheduleQueue)
    .where(and(eq(autoScheduleQueue.contentId, contentId), inArray(autoScheduleQueue.status, ACTIVE_STATUSES)))
  return rows.filter((row) => isApiServable(row.platform)).length
}

/**
 * Fill in the TikTok publication an old Content is missing.
 *
 * This is how the backlog gets cleared. Old Content was created before the
 * TikTok link was part of the form, so it has no TikTok Unggahan — which makes
 * it invisible to Auto Schedule, because copying starts FROM that publication.
 *
 * Refuses when the Content already went out on TikTok: a second TikTok
 * Unggahan would inflate /uploaded and leave the source of every copy
 * ambiguous. It is a correction of a missing record, not a way to record
 * another upload.
 */
export async function backfillTiktokPublication(
  db: DbConnection,
  contentId: string,
  input: { accountId: string; link: string; uploadedAt: string },
): Promise<string> {
  const link = input.link.trim()

  // Same shared rule the creation form uses, so a backlog entry cannot be
  // closed with a Shopee or Threads URL.
  const invalid = validateTiktokPublication({ accountId: input.accountId, link })
  if (invalid) throw new Error(invalid)

  const published = await db
    .select({ platform: unggahans.platform })
    .from(unggahans)
    .where(eq(unggahans.contentId, contentId))
  if (published.some((u) => u.platform === 'tiktok')) {
    throw new Error('Content ini sudah punya unggahan TikTok')
  }

  const featured = await db
    .select({ productId: contentProducts.productId })
    .from(contentProducts)
    .where(eq(contentProducts.contentId, contentId))
    .orderBy(asc(contentProducts.position))
  const productIds = featured
    .map((f) => f.productId)
    .filter((id): id is string => Boolean(id))

  if (productIds.length === 0) {
    throw new Error('Content belum punya produk yang bisa dipasarkan')
  }

  return createUnggahan(db, {
    contentId,
    platform: 'tiktok',
    socialAccountId: input.accountId,
    linkUpload: link,
    uploadedAt: input.uploadedAt,
    productIds,
  })
}

/**
 * Link an Akun to the engine's own account.
 *
 * Linking is not verifying: the status resets to 'unknown' because nothing has
 * been checked against the new mapping yet. Leaving a previous 'broken' there
 * would display a failure belonging to whatever was mapped before.
 */
export async function linkAccountToIntegration(
  db: DbConnection,
  accountId: string,
  integrationId: string,
): Promise<void> {
  const trimmed = integrationId.trim()
  if (!trimmed) throw new Error('Integration id tidak boleh kosong')
  const result = await db
    .update(accounts)
    .set({ postnifyIntegrationId: trimmed, postnifyStatus: 'unknown', postnifyCheckedAt: null })
    .where(eq(accounts.id, accountId))
  if (result.rowCount === 0) throw new Error('Akun tidak ditemukan')
}

/** Detach an Akun from the engine. Status resets for the same reason. */
export async function unlinkAccountIntegration(db: DbConnection, accountId: string): Promise<void> {
  await db
    .update(accounts)
    .set({ postnifyIntegrationId: null, postnifyStatus: 'unknown', postnifyCheckedAt: null })
    .where(eq(accounts.id, accountId))
}

/** Integration mappings for every Akun that has one — the input to a sync. */
export async function listIntegrationMappings(db: DbConnection): Promise<
  Array<{ accountId: string; integrationId: string | null; platform: string; username: string }>
> {
  const rows = await db
    .select({
      accountId: accounts.id,
      integrationId: accounts.postnifyIntegrationId,
      platform: accounts.platform,
      username: accounts.username,
    })
    .from(accounts)
    .where(isNull(accounts.archivedAt))
  return rows
}

/**
 * Record the outcome of one connection sync.
 *
 * Never writes `postnifyIntegrationId`: a failed check must not unlink an
 * account, or one engine outage would force re-linking every account by hand.
 */
export async function recordConnectionStatuses(
  db: DbConnection,
  results: Array<{ accountId: string; status: string; checkedAt: string | null }>,
): Promise<void> {
  for (const result of results) {
    await db
      .update(accounts)
      .set({ postnifyStatus: result.status, postnifyCheckedAt: result.checkedAt })
      .where(eq(accounts.id, result.accountId))
  }
}

function toRecord(row: typeof autoScheduleQueue.$inferSelect): QueueRowRecord {
  let productIds: string[] = []
  try {
    const parsed: unknown = JSON.parse(row.productIds)
    if (Array.isArray(parsed)) productIds = parsed.filter((p): p is string => typeof p === 'string')
  } catch {
    // A malformed list must not make the whole queue unreadable — an empty
    // selection is the honest fallback, and the row can still be retried.
    productIds = []
  }
  return {
    id: row.id,
    contentId: row.contentId,
    platform: row.platform,
    accountId: row.accountId,
    caption: row.caption,
    productIds,
    scheduledFor: row.scheduledFor,
    status: row.status as QueueStatus,
    externalPostId: row.externalPostId,
    publishedUrl: row.publishedUrl,
    failureReason: row.failureReason,
    unggahanId: row.unggahanId,
  }
}
