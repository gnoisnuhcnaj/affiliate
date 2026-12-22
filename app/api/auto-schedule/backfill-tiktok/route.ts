import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { backfillTiktokPublication, buildQueueForContent } from '@/lib/api-auto-schedule'
import { parsePublicationDate } from '@/lib/queue-build'
import { businessDateToday } from '@/lib/day-window'

/**
 * POST /api/auto-schedule/backfill-tiktok — fill in the TikTok publication an
 * old Content is missing.
 *
 * This is how the backlog clears. Old Content predates the TikTok link being
 * part of the form, so it has no TikTok Unggahan — and Auto Schedule copies
 * FROM that publication, so without it the Content is invisible to the queue.
 */
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as
    | {
        contentId?: unknown
        accountId?: unknown
        link?: unknown
        uploadedAt?: unknown
        cartConfirmed?: unknown
        cartProductIds?: unknown
      }
    | null

  const contentId = typeof body?.contentId === 'string' ? body.contentId.trim() : ''
  const accountId = typeof body?.accountId === 'string' ? body.accountId.trim() : ''
  const link = typeof body?.link === 'string' ? body.link.trim() : ''
  // Accepts BOTH precisions, exactly like `validateUnggahan`: a bare day from a
  // row recorded before the clock was asked for, and `YYYY-MM-DDTHH:mm` from
  // the dialog's datetime-local input. The old inline regex anchored on the day
  // alone, so the clock the operator typed failed it and was silently replaced
  // by today's date — which is why no TikTok row ever showed a time.
  const uploadedAt = parsePublicationDate(
    typeof body?.uploadedAt === 'string' ? body.uploadedAt : '',
    businessDateToday(),
  )

  if (!contentId) return NextResponse.json({ error: 'Content wajib dipilih' }, { status: 400 })

  try {
    const db = await getDbOrThrow()
    const unggahanId = await backfillTiktokPublication(db, contentId, {
      accountId,
      link,
      uploadedAt,
      cartConfirmed: typeof body?.cartConfirmed === 'boolean' ? body.cartConfirmed : undefined,
      // Filtered, not cast: a body is untrusted input, and a non-string in the
      // array would otherwise reach the insert as a `text` column value.
      // Narrowed to the Content's own products inside `backfillTiktokPublication`.
      ...(Array.isArray(body?.cartProductIds)
        ? { cartProductIds: body.cartProductIds.filter((id): id is string => typeof id === 'string') }
        : {}),
    })
    // Filling the backlog is what finally makes the Content eligible, so its
    // rows are built here — otherwise the Content would clear from the backlog
    // and still not appear in the queue (ADR-0023).
    await buildQueueForContent(db, contentId)
    return NextResponse.json({ ok: true, unggahanId })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mencatat unggahan TikTok'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
