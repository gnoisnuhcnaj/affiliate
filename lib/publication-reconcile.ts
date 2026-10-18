import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { autoScheduleQueue, autoScheduleStages, unggahans } from '@/db/schema'
import type { AutomateToolStageClient } from './automate-tools/types'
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
  client: AutomateToolStageClient,
  providerId = 'postnify',
  organizationId?: string,
  connectionId?: string,
): Promise<ReconcileOutcome[]> {
  const rows = await db
    .select({ queueId: autoScheduleStages.queueId, externalId: autoScheduleStages.externalId, providerAccountId: autoScheduleStages.providerAccountId, submissionSnapshot: autoScheduleStages.submissionSnapshot })
    .from(autoScheduleStages)
    .where(and(
      eq(autoScheduleStages.kind, 'main'), inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown']),
      providerId === 'postnify' ? or(eq(autoScheduleStages.providerId, providerId), isNull(autoScheduleStages.providerId)) : eq(autoScheduleStages.providerId, providerId),
      ...(organizationId ? [eq(autoScheduleStages.providerOrganizationId, organizationId)] : []),
      ...(connectionId ? [eq(autoScheduleStages.bufferConnectionId, connectionId)] : []),
    ))

  const inFlight = rows.filter(
    (row): row is typeof row & { externalId: string } =>
      Boolean(row.externalId),
  )

  const outcomes: ReconcileOutcome[] = []
  for (const row of inFlight) {
    try {
      const state = row.providerAccountId ? await client.fetchState(String(row.externalId), row.providerAccountId) : await client.fetchState(String(row.externalId))
      if (!state) {
        // The engine not knowing the post yet is not proof it was rejected —
        // its read endpoint is eventually consistent.
        outcomes.push({ queueId: row.queueId, result: 'skipped' })
        continue
      }
      const snapshot = row.submissionSnapshot
      if (snapshot?.publicationMode === 'threads_bundle') {
        const normalize = (value: string) => value.trim().replace(/\s+/g, ' ')
        const verified = state.threadTexts?.length === 2 && !!snapshot.reply && normalize(state.threadTexts[0]) === normalize(snapshot.caption) && normalize(state.threadTexts[1]) === normalize(snapshot.reply)
        if (state.status === 'failed' || (state.status === 'published' && !verified)) {
          await db.update(autoScheduleStages).set({ status: 'unknown', failureCode: 'thread_unverified', failureMessage: 'Postingan utama atau balasan belum dapat dipastikan — jangan kirim ulang' }).where(and(eq(autoScheduleStages.queueId, row.queueId), eq(autoScheduleStages.externalId, row.externalId), inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown'])))
          outcomes.push({ queueId: row.queueId, result: 'skipped' })
          continue
        }
      }
      if (state.status === 'published') {
        const outcome = await db.transaction(async (tx) => {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${row.queueId}))`)
          const [current] = await tx.select().from(autoScheduleStages).where(and(eq(autoScheduleStages.queueId, row.queueId), eq(autoScheduleStages.kind, 'main'))).limit(1)
          if (!current || (connectionId && current.bufferConnectionId !== connectionId) || current.externalId !== row.externalId || !['submitting', 'progress', 'unknown'].includes(current.status)) return { kind: 'unchanged' as const }
          const connection = tx as DbConnection
          const result = await reconcileFromResponse(connection, row.queueId, {
            kind: 'published', url: state.releaseUrl, publishedAt: state.publishedAt, threadTexts: state.threadTexts,
          })
          if (result.kind === 'completed') await ensureUnggahan(connection, row.queueId, String(state.releaseUrl), state.publishedAt)
          return result
        })
        outcomes.push({ queueId: row.queueId, result: outcome.kind, url: state.releaseUrl })
        continue
      }
      if (state.status === 'failed') {
        const outcome = await reconcileFromResponse(db, row.queueId, {
          kind: 'failed',
          url: null,
          publishedAt: null,
          message: 'Automate Tools melaporkan kegagalan',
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
  await db.transaction(async (tx) => {
    const connection = tx as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${queueId}))`)
    const row = await getQueueRow(connection, queueId)
    if (!row) return
    if (row.unggahanId) {
      await tx.update(autoScheduleQueue).set({ publishedUrl: url, updatedAt: new Date().toISOString() }).where(eq(autoScheduleQueue.id, queueId))
      return
    }
    const [stage] = await tx.select().from(autoScheduleStages).where(and(eq(autoScheduleStages.queueId, queueId), eq(autoScheduleStages.kind, 'main'))).limit(1)
    const unggahanId = await createUnggahan(connection, {
      contentId: row.contentId, platform: row.platform, socialAccountId: row.accountId,
      linkUpload: url,
      // Unknown provider time uses the stored day, never claims instant precision.
      uploadedAt: publishedAt ?? row.scheduledFor,
      caption: stage?.submissionSnapshot?.caption ?? row.caption, productIds: row.productIds, method: 'auto',
      ...(stage?.submissionSnapshot?.publicationMode === 'threads_bundle' ? { commentText: stage.submissionSnapshot.reply } : {}),
    })
    await tx.update(unggahans).set({
      ...(stage?.submissionSnapshot?.publicationMode === 'threads_bundle' ? { commentText: stage.submissionSnapshot.reply } : {}),
      bufferConnectionId: stage?.bufferConnectionId ?? null,
      providerId: stage?.providerId ?? 'postnify', providerPostId: stage?.externalId ?? null,
      providerAccountId: stage?.providerAccountId ?? null, providerOrganizationId: stage?.providerOrganizationId ?? null,
    }).where(eq(unggahans.id, unggahanId))
    await tx.update(autoScheduleQueue).set({ unggahanId, publishedUrl: url, updatedAt: new Date().toISOString() }).where(eq(autoScheduleQueue.id, queueId))
    await syncRowStatus(connection, queueId, row.platform)
  })
}

/**
 * The comment stage cannot be automated yet, so it is reported honestly instead
 * of being faked. Returning a reason keeps the UI from implying success.
 */
export function commentAutomationReason(): string {
  return 'Komentar otomatis belum tersedia di API mesin posting — catat secara manual'
}
