import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { recordManualStage } from '@/lib/publication-manual'

/**
 * POST /api/auto-schedule/report-manual — record (or correct) one stage.
 *
 * The body is a discriminated union on `stage`, because "which stage is this"
 * changes what is required: a comment may not exist before its main post, and
 * Shopee's main record additionally carries the cart confirmation. Inferring the
 * stage from which fields happen to be present would let a shopee row be closed
 * without its cart.
 *
 * Every rule lives in `lib/` — no test in this repo imports a route handler, so
 * logic written here is logic unverified.
 */
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as {
    queueId?: unknown
    id?: unknown
    stage?: unknown
    url?: unknown
    link?: unknown
    publishedAt?: unknown
    uploadedAt?: unknown
    expectedRevision?: unknown
    cartConfirmed?: unknown
    picMemberId?: unknown
    notes?: unknown
  } | null

  const queueId = typeof body?.queueId === 'string' ? body.queueId : typeof body?.id === 'string' ? body.id : ''
  if (!queueId) return NextResponse.json({ error: 'Baris wajib dipilih' }, { status: 400 })

  const stage = typeof body?.stage === 'string' ? body.stage : 'main'
  if (stage !== 'main' && stage !== 'comment' && stage !== 'cart') {
    return NextResponse.json({ error: 'Tahap tidak dikenal' }, { status: 400 })
  }

  // `link` is accepted as an alias because older clients send it; `url` wins
  // when both appear so the newer contract is unambiguous.
  const url = typeof body?.url === 'string' ? body.url : typeof body?.link === 'string' ? body.link : ''
  const publishedAt =
    typeof body?.publishedAt === 'string'
      ? body.publishedAt
      : typeof body?.uploadedAt === 'string'
        ? body.uploadedAt
        : ''

  try {
    const db = await getDbOrThrow()
    const result = await recordManualStage(db, queueId, {
      kind: stage,
      url,
      publishedAtInput: publishedAt,
      expectedRevision: typeof body?.expectedRevision === 'number' ? body.expectedRevision : undefined,
      cartConfirmed: typeof body?.cartConfirmed === 'boolean' ? body.cartConfirmed : undefined,
      picMemberId: typeof body?.picMemberId === 'string' ? body.picMemberId : null,
      notes: typeof body?.notes === 'string' ? body.notes : undefined,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mencatat unggahan'
    const status = /belum selesai|lebih awal|sudah berubah|sedang diproses/i.test(message) ? 409 : 400
    return NextResponse.json({ error: message }, { status })
  }
}
