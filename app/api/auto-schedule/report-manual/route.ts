import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { getQueueRow, recordCompletion } from '@/lib/api-auto-schedule'
import { createUnggahan } from '@/lib/api-unggahan'
import { businessDateToday } from '@/lib/day-window'

/**
 * POST /api/auto-schedule/report-manual — close a queue row the engine cannot
 * post.
 *
 * Used for platforms with no engine yet (Shopee today — ADR-0022). Staff upload
 * by hand, then record the URL here: the Unggahan is created and the queue row
 * completes in ONE request, so the row can never end up "recorded but still
 * queued" or the reverse.
 *
 * The link is required and must belong to the row's platform — the same check
 * the ordinary unggahan endpoint performs, so a Shopee row cannot be closed
 * with a Threads URL.
 */
export async function POST(request: Request) {
  const auth = await requireRole('editor')
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as { id?: unknown; link?: unknown } | null
  const id = typeof body?.id === 'string' ? body.id : ''
  const link = typeof body?.link === 'string' ? body.link.trim() : ''
  if (!id) return NextResponse.json({ error: 'Baris wajib dipilih' }, { status: 400 })
  if (!link) return NextResponse.json({ error: 'Link unggahan wajib diisi' }, { status: 400 })

  const db = await getDbOrThrow()
  const row = await getQueueRow(db, id)
  if (!row) return NextResponse.json({ error: 'Baris tidak ditemukan' }, { status: 404 })
  if (row.status === 'completed') {
    return NextResponse.json({ error: 'Baris sudah selesai' }, { status: 409 })
  }
  if (row.productIds.length === 0) {
    return NextResponse.json(
      { error: 'Baris tidak memuat produk untuk dipasarkan' },
      { status: 400 },
    )
  }

  try {
    // Reuse the existing registrar: it validates the link against the platform,
    // defaults the date, and writes the product rows.
    const unggahanId = await createUnggahan(db, {
      contentId: row.contentId,
      platform: row.platform,
      socialAccountId: row.accountId,
      linkUpload: link,
      uploadedAt: row.scheduledFor || businessDateToday(),
      caption: row.caption,
      productIds: row.productIds,
    })
    await recordCompletion(db, id, { publishedUrl: link, unggahanId })
    return NextResponse.json({ ok: true, unggahanId })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mencatat unggahan'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
