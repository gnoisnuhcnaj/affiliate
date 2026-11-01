import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { getPublicationCalendar } from '@/lib/publication-calendar'
import { publicationCalendarMonthRange } from '@/lib/publication-scheduling'

export async function GET(request: Request) {
  const auth = await requirePagePermission('/content', 'view')
  if (!auth.ok) return auth.response
  const params = new URL(request.url).searchParams
  const queueId = params.get('queueId')?.trim() ?? ''
  const month = params.get('month') ?? ''
  if (!queueId || !publicationCalendarMonthRange(month)) {
    return NextResponse.json({ error: 'queueId dan month=YYYY-MM wajib valid' }, { status: 400 })
  }
  try {
    const result = await getPublicationCalendar(await getDbOrThrow(), queueId, month)
    if (!result) return NextResponse.json({ error: 'Baris antrean atau Akun tidak ditemukan' }, { status: 404 })
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('GET auto-schedule calendar failed:', error)
    return NextResponse.json({ error: 'Gagal memuat kalender akun' }, { status: 500 })
  }
}
