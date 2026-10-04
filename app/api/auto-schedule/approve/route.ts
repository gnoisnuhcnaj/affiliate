import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { accounts } from '@/db/schema'
import { requireRole } from '@/lib/api-auth-middleware'
import {
  getQueueRow,
  listQueueRows,
  recordCompletion,
  recordFailure,
  recordSubmission,
} from '@/lib/api-auto-schedule'
import { createUnggahan } from '@/lib/api-unggahan'
import { approveRows, syncRows, type QueueRow } from '@/lib/auto-schedule'
import { getAutomateToolClient } from '@/lib/automate-tools/registry'
import { toStageClient } from '@/lib/automate-tools/stage-adapter'
import { reconcileInFlight } from '@/lib/publication-reconcile'

/**
 * POST /api/auto-schedule/approve — submit the named rows to the engine.
 *
 * Approving IS submitting: there is no separate "approved" state, so a row goes
 * straight from pending (or failed, on retry) to progress.
 *
 * Each row is handled on its own and failures are recorded per row — one bad
 * row must not abandon the rest of a batch approval.
 */
export async function POST(request: Request) {
  const auth = await requireRole('editor')
  if (!auth.ok) return auth.response

  const db = await getDbOrThrow()
  // Resolved per request, database first, so a key an admin replaced from the
  // app applies on the next approval without a restart (ADR-0035).
  const client = await getAutomateToolClient(db)
  if (!client) {
    return NextResponse.json({ error: 'Automate Tools belum dikonfigurasi' }, { status: 503 })
  }

  const body = (await request.json().catch(() => null)) as { ids?: string[] } | null
  const ids = (body?.ids ?? []).filter((id): id is string => typeof id === 'string' && id.length > 0)
  if (ids.length === 0) {
    return NextResponse.json({ error: 'Pilih minimal satu baris' }, { status: 400 })
  }

  const results: Array<{ id: string; status: string; failureReason: string | null }> = []
  for (const id of ids) {
    const stored = await getQueueRow(db, id)
    if (!stored) {
      results.push({ id, status: 'missing', failureReason: 'Baris tidak ditemukan' })
      continue
    }
    // Rows already in flight or done are left alone — approving twice must not
    // send the same post twice.
    if (stored.status === 'progress' || stored.status === 'completed') {
      results.push({ id, status: stored.status, failureReason: null })
      continue
    }

    const [account] = await db
      .select({ integrationId: accounts.postnifyIntegrationId })
      .from(accounts)
      .where(eq(accounts.id, stored.accountId))
      .limit(1)

    const row: QueueRow = {
      contentId: stored.contentId,
      platform: stored.platform as QueueRow['platform'],
      accountId: stored.accountId,
      caption: stored.caption,
      scheduledFor: stored.scheduledFor,
      status: stored.status,
      externalPostId: stored.externalPostId,
      publishedUrl: stored.publishedUrl,
      failureReason: stored.failureReason,
      productIds: stored.productIds,
    }

    const [approved] = await approveRows([row], {
      client,
      accountIntegrationId: () => account?.integrationId ?? null,
    })

    if (approved?.status === 'progress' && approved.externalPostId) {
      await recordSubmission(db, id, approved.externalPostId)
    } else {
      await recordFailure(db, id, approved?.failureReason ?? 'Gagal mengirim ke mesin posting')
    }
    results.push({
      id,
      status: approved?.status ?? stored.status,
      failureReason: approved?.failureReason ?? null,
    })
  }

  return NextResponse.json({ results })
}

/**
 * PATCH /api/auto-schedule/approve — ask the engine what became of the rows in
 * flight, and record what came back.
 *
 * Called by the page and, later, by whatever periodic runner is chosen. It is a
 * separate verb from POST because it changes no decision: it only reports on
 * work that was already approved.
 */
export async function PATCH() {
  const auth = await requireRole('editor')
  if (!auth.ok) return auth.response

  const db = await getDbOrThrow()
  // Resolved per request, database first, so a key an admin replaced from the
  // app applies on the next approval without a restart (ADR-0035).
  const client = await getAutomateToolClient(db)
  if (!client) {
    return NextResponse.json({ error: 'Automate Tools belum dikonfigurasi' }, { status: 503 })
  }

  // Reconciliation runs through the stage model, so a completed main post no
  // longer completes the whole row: its self-comment is still owed, and folding
  // the outcome through `syncRows` alone would mark the job finished early.
  const outcomes = await reconcileInFlight(db, toStageClient(client))

  const completed = outcomes.filter((o) => o.result === 'completed').length
  const stillFlying = outcomes.filter((o) => o.result === 'progress' || o.result === 'skipped').length
  return NextResponse.json({
    ok: true,
    checked: outcomes.length,
    completed,
    inFlight: stillFlying,
    // The comment stage cannot be automated against this provider yet, so the
    // response says so instead of implying the job is done.
    note: 'Tahap komentar dicatat manual',
  })
}