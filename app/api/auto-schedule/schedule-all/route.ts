import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { scheduleAllPlatformsForContent } from '@/lib/publication-schedule-all'
import { scheduleSelectedPlatforms } from '@/lib/publication-schedule-selected'
import { isRegisterPlatform } from '@/lib/register-publication-plan'

/**
 * POST /api/auto-schedule/schedule-all — schedule all remaining Mobile MCP platforms
 * (`tiktok`, `instagram`, `facebook`, `shopee`) for a Content into one 1-hour account block.
 * With `platforms`, schedule only those; that list may also name `threads` (via Buffer).
 */
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as {
    contentId?: unknown
    startScheduledAt?: unknown
    expectedRevision?: unknown
    platforms?: unknown
  } | null

  const contentId = typeof body?.contentId === 'string' ? body.contentId.trim() : ''
  if (!contentId) {
    return NextResponse.json({ error: 'Content wajib dipilih' }, { status: 400 })
  }
  const startScheduledAt =
    typeof body?.startScheduledAt === 'string' && body.startScheduledAt.trim().length > 0
      ? body.startScheduledAt.trim()
      : undefined
  const platforms = body?.platforms
  if (platforms !== undefined && (!Array.isArray(platforms) || platforms.length === 0 || !platforms.every(isRegisterPlatform))) {
    return NextResponse.json({ error: 'Platform tidak valid' }, { status: 400 })
  }
  const expectedRevision = typeof body?.expectedRevision === 'number' ? body.expectedRevision : undefined

  try {
    const db = await getDbOrThrow()
    const result = platforms
      ? await scheduleSelectedPlatforms(db, { contentId, platforms, startScheduledAt })
      : await scheduleAllPlatformsForContent(db, { contentId, startScheduledAt, expectedRevision })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.statusCode ?? 400 })
    }
    return NextResponse.json(result, { status: 202 })
  } catch (error) {
    console.error('POST /api/auto-schedule/schedule-all failed:', error)
    return NextResponse.json({ error: 'Gagal menjadwalkan semua platform' }, { status: 500 })
  }
}
