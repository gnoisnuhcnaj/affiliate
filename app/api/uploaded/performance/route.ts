import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { listContentPerformance } from '@/lib/api-uploaded-metrics'

export const dynamic = 'force-dynamic'

/**
 * GET /api/uploaded/performance?contentId= — latest metrics per platform of one
 * Content, for the Workspace Overview tab.
 *
 * Gated on /uploaded rather than /content: the numbers belong to that page, and
 * a member without it must not reach them through the Workspace.
 */
export async function GET(request: Request) {
  try {
    const gate = await requirePagePermission('/uploaded', 'view')
    if (!gate.ok) return gate.response

    const contentId = new URL(request.url).searchParams.get('contentId')?.trim()
    if (!contentId) return NextResponse.json({ error: 'contentId wajib diisi' }, { status: 400 })

    const db = await getDbOrThrow()
    return NextResponse.json({ platforms: await listContentPerformance(db, contentId) })
  } catch (error) {
    console.error('GET uploaded performance failed:', error)
    return NextResponse.json({ error: 'Gagal memuat performa' }, { status: 500 })
  }
}
