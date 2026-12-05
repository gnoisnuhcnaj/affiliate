import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { listActiveUploadFailureAlerts } from '@/lib/mobile-upload-alerts'

export const dynamic = 'force-dynamic'

/**
 * GET /api/auto-schedule/failure-alerts — currently unresolved failed / uncertain
 * upload stages for dashboard badges, filters, and real-time error toasts.
 */
export async function GET() {
  try {
    const gate = await requirePagePermission('/content', 'view')
    if (!gate.ok) return gate.response

    const db = await getDbOrThrow()
    const payload = await listActiveUploadFailureAlerts(db)
    return NextResponse.json(payload, {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch (error) {
    console.error('GET /api/auto-schedule/failure-alerts failed:', error)
    return NextResponse.json(
      { error: 'Gagal memuat notifikasi kegagalan unggahan' },
      { status: 500, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }
}
