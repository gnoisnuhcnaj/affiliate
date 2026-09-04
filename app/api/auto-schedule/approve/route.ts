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
  type StoredQueueRow,
} from '@/lib/api-auto-schedule'
import { createUnggahan } from '@/lib/api-unggahan'
import { approveRows, syncRows } from '@/lib/auto-schedule'
import { getPostnifyClient, postnifyConfigured } from '@/lib/postnify'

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

  if (!postnifyConfigured()) {
    return NextResponse.json(
      { error: 'POSTNIFY_API_KEY belum dikonfigurasi di server' },
      { status: 503 },
    )
  }
  const client = getPostnifyClient()
  if (!client) {
    return NextResponse.json({ error: 'Mesin posting tidak tersedia' }, { status: 503 })
  }

  const body = (await request.json().catch(() => null)) as { ids?: string[] } | null
  const ids = (body?.ids ?? []).filter((id): id is string => typeof id === 'string' && id.length > 0)
  if (ids.length === 0) {
    return NextResponse.json({ error: 'Pilih minimal satu baris' }, { status: 400 })
  }

  const db = await getDbOrThrow()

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

    const row: StoredQueueRow = {
      contentId: stored.contentId,
      platform: stored.platform as StoredQueueRow['platform'],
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

  if (!postnifyConfigured()) {
    return NextResponse.json(
      { error: 'POSTNIFY_API_KEY belum dikonfigurasi di server' },
      { status: 503 },
    )
  }
  const client = getPostnifyClient()
  if (!client) {
    return NextResponse.json({ error: 'Mesin posting tidak tersedia' }, { status: 503 })
  }

  const db = await getDbOrThrow()
  // Through listQueueRows, not a raw select: it decodes the JSON product list,
  // which the Unggahan created below needs.
  const inFlight = (await listQueueRows(db)).filter((r) => r.status === 'progress' && r.externalPostId)

  const rows: StoredQueueRow[] = inFlight.map((r) => ({
    contentId: r.contentId,
    platform: r.platform as StoredQueueRow['platform'],
    accountId: r.accountId,
    caption: r.caption,
    scheduledFor: r.scheduledFor,
    status: 'progress' as const,
    externalPostId: r.externalPostId,
    publishedUrl: r.publishedUrl,
    failureReason: r.failureReason,
    productIds: r.productIds,
  }))

  const synced = await syncRows(rows, { client })

  const results: Array<{ id: string; status: string }> = []
  for (const [index, row] of synced.entries()) {
    const stored = inFlight[index]
    if (!stored) continue

    if (row.status === 'completed' && row.publishedUrl) {
      // The Unggahan is created here, in the same beat as the completion —
      // never before. That is what keeps /uploaded free of posts that never
      // happened, and it is why the link column stays NOT NULL.
      let unggahanId: string | null = stored.unggahanId
      if (!unggahanId) {
        // Every Unggahan markets at least one product — a row with none would
        // be a publication that promotes nothing, and the /uploaded table
        // reads the products column. Refuse rather than record a hollow row.
        if (stored.productIds.length === 0) {
          await recordFailure(db, stored.id, 'Baris tidak memuat produk untuk dipasarkan')
          results.push({ id: stored.id, status: 'failed' })
          continue
        }
        // Reuse the existing registrar rather than inserting by hand: it
        // normalises the URL, defaults the date, and writes the product rows.
        unggahanId = await createUnggahan(db, {
          contentId: stored.contentId,
          platform: stored.platform,
          socialAccountId: stored.accountId,
          linkUpload: row.publishedUrl,
          uploadedAt: stored.scheduledFor,
          caption: stored.caption,
          productIds: stored.productIds,
        })
      }
      await recordCompletion(db, stored.id, { publishedUrl: row.publishedUrl, unggahanId })
    } else if (row.status === 'failed') {
      await recordFailure(db, stored.id, row.failureReason ?? 'Gagal pada mesin posting')
    }
    results.push({ id: stored.id, status: row.status })
  }

  return NextResponse.json({ results })
}
