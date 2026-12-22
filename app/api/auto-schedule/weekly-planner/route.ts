import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import {
  commitWeeklyBatchPlan,
  getMobileWeeklyPlannerData,
  previewWeeklyBatchPlan,
} from '@/lib/mobile-weekly-planner'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const auth = await requirePagePermission('/content', 'view')
    if (!auth.ok) return auth.response

    const url = new URL(request.url)
    const startDate = url.searchParams.get('startDate')
    const db = await getDbOrThrow()
    const payload = await getMobileWeeklyPlannerData(db, { startDate })
    return NextResponse.json(payload)
  } catch (error) {
    console.error('GET /api/auto-schedule/weekly-planner failed:', error)
    return NextResponse.json({ error: 'Gagal memuat planner mingguan HP' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    if (!sameOriginMutation(request)) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }
    const auth = await requirePagePermission('/content', 'edit')
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => null)) as
      | {
          mode?: unknown
          contentIds?: unknown
          startDate?: unknown
          startHour?: unknown
          endHour?: unknown
          maxBlocksPerAccountPerDay?: unknown
        }
      | null

    const mode = body?.mode === 'commit' ? 'commit' : 'preview'
    const contentIds = Array.isArray(body?.contentIds)
      ? body.contentIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      : []

    if (contentIds.length === 0) {
      return NextResponse.json(
        { error: 'Pilih minimal satu Content untuk dijadwalkan' },
        { status: 400 },
      )
    }

    const startDate = typeof body?.startDate === 'string' ? body.startDate : undefined
    const startHour = typeof body?.startHour === 'number' && Number.isFinite(body.startHour) ? body.startHour : undefined
    const endHour = typeof body?.endHour === 'number' && Number.isFinite(body.endHour) ? body.endHour : undefined
    const maxBlocksPerAccountPerDay =
      typeof body?.maxBlocksPerAccountPerDay === 'number' && Number.isFinite(body.maxBlocksPerAccountPerDay)
        ? body.maxBlocksPerAccountPerDay
        : undefined

    const db = await getDbOrThrow()
    if (mode === 'preview') {
      const simulation = await previewWeeklyBatchPlan(db, {
        contentIds,
        startDate,
        startHour,
        endHour,
        maxBlocksPerAccountPerDay,
      })
      return NextResponse.json({ ok: true, mode: 'preview', ...simulation })
    }

    const result = await commitWeeklyBatchPlan(db, {
      contentIds,
      startDate,
      startHour,
      endHour,
      maxBlocksPerAccountPerDay,
    })
    return NextResponse.json({ ok: true, mode: 'commit', ...result })
  } catch (error) {
    console.error('POST /api/auto-schedule/weekly-planner failed:', error)
    return NextResponse.json({ error: 'Gagal memproses batch planner mingguan' }, { status: 500 })
  }
}
