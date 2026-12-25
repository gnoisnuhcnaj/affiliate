import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { publicationCalendarMonthRange } from '@/lib/publication-scheduling'
import { getRegisterScheduleMonth } from '@/lib/register-schedule-calendar'

/** GET /api/auto-schedule/account-calendar?account=&month= — one Akun's month, before its Content exists. */
export async function GET(request: Request) {
  const auth = await requirePagePermission('/content', 'view')
  if (!auth.ok) return auth.response
  const params = new URL(request.url).searchParams
  const account = params.get('account')?.trim() ?? ''
  const month = params.get('month') ?? ''
  if (!account || !publicationCalendarMonthRange(month)) {
    return NextResponse.json({ error: 'account dan month=YYYY-MM wajib valid' }, { status: 400 })
  }
  try {
    const result = await getRegisterScheduleMonth(await getDbOrThrow(), account, month)
    if (!result) return NextResponse.json({ error: 'Akun tidak ditemukan' }, { status: 404 })
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('GET auto-schedule account-calendar failed:', error)
    return NextResponse.json({ error: 'Gagal memuat jadwal akun' }, { status: 500 })
  }
}
