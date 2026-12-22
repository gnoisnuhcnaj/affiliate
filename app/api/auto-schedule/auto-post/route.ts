import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { dispatchQueueComment, dispatchQueueMain } from '@/lib/provider-dispatch'
import { normalizeFutureScheduledAt } from '@/lib/publication-scheduling'

/**
 * POST /api/auto-schedule/auto-post — dispatch the MAIN post for one row.
 *
 * Accepting the request is what makes work durable, so this returns 202 once
 * the claim and the lock are written, not once a browser timer has been set.
 * Only the main post is dispatched: the provider exposes no comment endpoint,
 * so promising a full two-stage run here would be a lie (see
 * provider-contract-findings.md).
 */

export async function POST(request: Request) {
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response
  const fetchSite = request.headers.get('sec-fetch-site')
  if (
    (request.headers.has('origin') ||
      request.headers.has('cookie') ||
      (fetchSite !== null && fetchSite !== 'same-origin')) &&
    !sameOriginMutation(request)
  ) {
    return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  }

  const body = (await request.json().catch(() => null)) as
    | { queueId?: unknown; kind?: unknown; expectedRevision?: unknown; scheduledAt?: unknown }
    | null
  const queueId = typeof body?.queueId === 'string' ? body.queueId : ''
  if (!queueId) return NextResponse.json({ error: 'Baris wajib dipilih' }, { status: 400 })
  const kind = body?.kind === 'comment' ? 'comment' : 'main'
  const scheduledAt = normalizeFutureScheduledAt(body?.scheduledAt)
  if (!scheduledAt) return NextResponse.json({ error: 'Jadwal wajib berupa waktu ISO masa depan yang valid' }, { status: 400 })
  const expectedRevision = typeof body?.expectedRevision === 'number' ? body.expectedRevision : undefined

  try {
    const db = await getDbOrThrow()
    // Credential resolved per request, database first: a key an admin replaced
    // from the app applies on the next dispatch, with no restart (ADR-0035).
    const result =
      kind === 'comment'
        ? await dispatchQueueComment(db, queueId, expectedRevision, scheduledAt)
        : await dispatchQueueMain(db, queueId, expectedRevision, scheduledAt)
    if (result.stage === 'unknown') {
      return NextResponse.json({ ok: true, stage: 'unknown', message: 'Hasil sedang diverifikasi — jangan kirim ulang' }, { status: 202 })
    }
    if (!result.ok) {
      // A refused dispatch is a conflict or a precondition, not a server error:
      // the operator can act on the message.
      const status = /sedang diproses|sudah selesai|sudah berubah|bentrok/i.test(result.error ?? '') ? 409 : 400
      return NextResponse.json({ error: result.error }, { status })
    }
    return NextResponse.json({ ok: true, stage: result.stage, externalId: result.externalId }, { status: 202 })
  } catch (error) {
    console.error('auto-post failed:', error)
    return NextResponse.json({ error: 'Gagal mengirim postingan' }, { status: 500 })
  }
}
