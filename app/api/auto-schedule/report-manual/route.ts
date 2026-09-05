import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { getQueueRow, recordCompletion } from '@/lib/api-auto-schedule'
import { createUnggahan, updateUnggahan, validateUnggahan } from '@/lib/api-unggahan'
import { businessDateToday } from '@/lib/day-window'

/**
 * POST /api/auto-schedule/report-manual — record (or correct) a queue row the
 * engine cannot post.
 *
 * Used for platforms with no engine yet (Shopee today — ADR-0022). Staff upload
 * by hand, then record the URL here: the Unggahan is created and the queue row
 * completes in ONE request, so the row can never end up "recorded but still
 * queued" or the reverse.
 *
 * Re-submitting a COMPLETED row corrects it rather than duplicating: the
 * existing Unggahan is updated in place. Without that, fixing a mistyped link
 * would leave the wrong row in /uploaded and add a second publication for one
 * piece of work.
 *
 * The link is required and validated through the ordinary unggahan rules, so a
 * Shopee row cannot be closed with a Threads URL.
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
  if (row.productIds.length === 0) {
    return NextResponse.json(
      { error: 'Baris tidak memuat produk untuk dipasarkan' },
      { status: 400 },
    )
  }
  // The link must belong to the row's own platform — otherwise a Shopee row
  // could be closed with a Threads URL, and /uploaded would carry a link that
  // points somewhere else entirely.
  const platformError = validateUnggahan({
    platform: row.platform,
    linkUpload: link,
    productIds: row.productIds,
    contentId: row.contentId,
    socialAccountId: row.accountId,
  })
  if (platformError) return NextResponse.json({ error: platformError }, { status: 400 })

  try {
    // A completed row is being CORRECTED, not recorded: reuse the Unggahan it
    // already produced instead of creating a second one, or the same
    // publication would appear twice in /uploaded.
    const unggahanId =
      row.unggahanId ??
      (await createUnggahan(db, {
        contentId: row.contentId,
        platform: row.platform,
        socialAccountId: row.accountId,
        linkUpload: link,
        uploadedAt: row.scheduledFor || businessDateToday(),
        caption: row.caption,
        productIds: row.productIds,
      }))

    if (row.unggahanId) {
      await updateUnggahan(db, row.unggahanId, { linkUpload: link, caption: row.caption })
    }
    await recordCompletion(db, id, { publishedUrl: link, unggahanId })
    return NextResponse.json({ ok: true, unggahanId })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mencatat unggahan'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
