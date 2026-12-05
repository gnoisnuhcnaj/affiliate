import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { getMobileScheduleTimeline } from '@/lib/mobile-schedule-control'

/** GET /api/auto-schedule/mobile-timeline — upcoming HP queue + recent execution logs. */
export async function GET() {
  const auth = await requirePagePermission('/content', 'view')
  if (!auth.ok) return auth.response

  try {
    const db = await getDbOrThrow()
    const data = await getMobileScheduleTimeline(db)
    return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('GET /api/auto-schedule/mobile-timeline failed:', error)
    return NextResponse.json({ error: 'Gagal memuat timeline jadwal HP' }, { status: 500 })
  }
}
