import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { resolveUnknownMobileJob } from '@/lib/mobile-schedule-control'

/**
 * POST /api/auto-schedule/resolve-unknown — resolve a `Perlu Cek HP` (`unknown`)
 * mobile upload stage or delayed TikTok cart job as either published or reset.
 */
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as {
    targetKind?: unknown
    id?: unknown
    stageKind?: unknown
    resolution?: unknown
    publishedUrl?: unknown
  } | null

  const targetKind = body?.targetKind === 'tiktok_cart' ? 'tiktok_cart' : 'stage'
  const id = typeof body?.id === 'string' ? body.id.trim() : ''
  const stageKind =
    body?.stageKind === 'comment' ? 'comment' : body?.stageKind === 'main' ? 'main' : undefined
  const resolution =
    body?.resolution === 'published' || body?.resolution === 'reset' ? body.resolution : null
  const publishedUrl = typeof body?.publishedUrl === 'string' ? body.publishedUrl.trim() : undefined

  if (!id || !resolution) {
    return NextResponse.json({ error: 'Target dan keputusan resolusi wajib diisi' }, { status: 400 })
  }

  try {
    const db = await getDbOrThrow()
    const result = await resolveUnknownMobileJob(db, {
      targetKind,
      id,
      stageKind,
      resolution,
      publishedUrl,
      recordedByMemberId: auth.member.id,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.statusCode ?? 400 })
    }
    return NextResponse.json(result)
  } catch (error) {
    console.error('POST /api/auto-schedule/resolve-unknown failed:', error)
    return NextResponse.json({ error: 'Gagal menyelesaikan status Perlu Cek HP' }, { status: 500 })
  }
}
