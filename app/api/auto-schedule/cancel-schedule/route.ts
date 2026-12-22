import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { cancelMobileScheduledStage } from '@/lib/mobile-schedule-control'
import { cancelTikTokCartJob } from '@/lib/tiktok-cart-scheduling'

/**
 * POST /api/auto-schedule/cancel-schedule — cancel an unclaimed scheduled Mobile MCP
 * upload (`queueId`) or delayed TikTok cart job (`cartJobId`).
 */
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as {
    queueId?: unknown
    kind?: unknown
    cartJobId?: unknown
  } | null
  const queueId = typeof body?.queueId === 'string' ? body.queueId.trim() : ''
  const kind = body?.kind === 'comment' ? 'comment' : body?.kind === 'main' ? 'main' : undefined
  const cartJobId = typeof body?.cartJobId === 'string' ? body.cartJobId.trim() : ''
  if (!queueId && !cartJobId) {
    return NextResponse.json({ error: 'queueId atau cartJobId wajib diisi' }, { status: 400 })
  }

  try {
    const db = await getDbOrThrow()
    const result = cartJobId
      ? await cancelTikTokCartJob(db, cartJobId)
      : await cancelMobileScheduledStage(db, { queueId, kind })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.statusCode ?? 400 })
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('POST /api/auto-schedule/cancel-schedule failed:', error)
    return NextResponse.json({ error: 'Gagal membatalkan jadwal' }, { status: 500 })
  }
}
