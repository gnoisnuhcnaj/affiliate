import { eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { autoScheduleQueue, autoScheduleStages } from '@/db/schema'
import type { PostnifyStageClient } from './publication-dispatch'
import { reconcileFromResponse, syncRowStatus } from './publication-dispatch'
import { createUnggahan } from './api-unggahan'
import { getQueueRow } from './api-auto-schedule'

/**
 * Reconciliation of dispatched main posts.
 *
 * A post that reached the provider but whose response never came back must not
 * be treated as failed — that is how a retry turns into a duplicate publication.
 * This module asks the engine what became of each in-flight row and records only
 * what the engine actually confirms.
 *
 * It is called deliberately (a button, a worker, a callback) rather than as a
 * side effect of rendering: a read that mutates makes the page behave
 * differently depending on how often it is viewed.
 */

export interface ReconcileOutcome {
  queueId: string
  result: 'completed' | 'progress' | 'failed' | 'unchanged' | 'skipped'
  url?: string | null
}

/**
 * Ask the engine about every in-flight main post.
 *
 * Rows are processed one at a time with per-row isolation: one engine outage or
 * one malformed response must not stop the rest of the queue from reconciling.
 */
export async function reconcileInFlight(
  db: DbConnection,
  client: PostnifyStageClient,
): Promise<ReconcileOutcome[]> {
  const rows = await db
    .select({ queueId: autoScheduleStages.queueId, externalId: autoScheduleStages.externalId })
    .from(autoScheduleStages)
    .where(eq(autoScheduleStages.kind, 'main'))

  const inFlight = rows.filter(
    (row): row is { queueId: string; externalId: string } =>
      Boolean(row.externalId),
  )

  const outcomes: ReconcileOutcome[] = []
  for (const row of inFlight) {
    try {
      const state = await client.fetchState(String(row.externalId))
      if (!state) {
        // The engine not knowing the post yet is not proof it was rejected —
        // its read endpoint is eventually consistent.
        outcomes.push({ queueId: row.queueId, result: 'skipped' })
        continue
      }
      if (state.state === 'PUBLISHED') {
        const outcome = await reconcileFromResponse(db, row.queueId, {
          kind: 'published',
          url: state.releaseURL,
          publishedAt: state.publishedAt,
        })
        if (outcome.kind === 'completed') {
          await ensureUnggahan(db, row.queueId, String(state.releaseURL), state.publishedAt)
        }
        outcomes.push({ queueId: row.queueId, result: outcome.kind, url: state.releaseURL })
        continue
      }
      if (state.state === 'FAILED' || state.state === 'ERROR') {
        const outcome = await reconcileFromResponse(db, row.queueId, {
          kind: 'failed',
          url: null,
          publishedAt: null,
          message: 'Mesin posting melaporkan kegagalan',
        })
        outcomes.push({ queueId: row.queueId, result: outcome.kind })
        continue
      }
      outcomes.push({ queueId: row.queueId, result: 'progress' })
    } catch {
      // A network error while reconciling says nothing about the post itself,
      // so the row is left in flight rather than failed.
      outcomes.push({ queueId: row.queueId, result: 'skipped' })
    }
  }
  return outcomes
}

/**
 * Create the Unggahan for a confirmed main post, once.
 *
 * This is the hand-off: the queue row is a promise, the Unggahan is the record.
 * Guarding on the existing id is what stops a second confirmation (a replayed
 * callback, or the button pressed twice) from creating a second publication.
 */
async function ensureUnggahan(
  db: DbConnection,
  queueId: string,
  url: string,
  publishedAt: string | null,
): Promise<void> {
  const row = await getQueueRow(db, queueId)
  if (!row) return
  if (row.unggahanId) {
    await db
      .update(autoScheduleQueue)
      .set({ publishedUrl: url, updatedAt: new Date().toISOString() })
      .where(eq(autoScheduleQueue.id, queueId))
    return
  }

  const unggahanId = await createUnggahan(db, {
    contentId: row.contentId,
    platform: row.platform,
    socialAccountId: row.accountId,
    linkUpload: url,
    // Falls back to the scheduled day when the engine gives no timestamp: the
    // column is NOT NULL, and 'unknown' precision is recorded alongside so the
    // value is never mistaken for a measured instant.
    uploadedAt: publishedAt ?? row.scheduledFor,
    caption: row.caption,
    productIds: row.productIds,
    // This module only ever runs on the engine's confirmation, so the
    // publication is automatic by definition. Stamped HERE rather than left to
    // a later join with the queue row: this row outlives that work item, and
    // the method must still be answerable when the queue row is gone.
    method: 'auto',
  })

  await db
    .update(autoScheduleQueue)
    .set({ unggahanId, publishedUrl: url, updatedAt: new Date().toISOString() })
    .where(eq(autoScheduleQueue.id, queueId))
  await syncRowStatus(db, queueId, row.platform)
}

/**
 * The comment stage cannot be automated yet, so it is reported honestly instead
 * of being faked. Returning a reason keeps the UI from implying success.
 */
export function commentAutomationReason(): string {
  return 'Komentar otomatis belum tersedia di API mesin posting — catat secara manual'
}
