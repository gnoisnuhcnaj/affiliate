import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { parseUnggahanMetricsQueueInput } from '@/lib/api-inputs'
import { queueRefresh } from '@/lib/api-uploaded-metrics'
import { unggahans } from '@/db/schema'
import { inArray } from 'drizzle-orm'

export const dynamic = 'force-dynamic'

/** Bulk staff trigger: queue several Unggahan for measurement in one click. */
export async function POST(request: Request) {
  try {
    const auth = await requirePagePermission('/uploaded', 'edit')
    if (!auth.ok) return auth.response

    const body = await request.json().catch(() => null)
    const parsed = parseUnggahanMetricsQueueInput(body)
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

    const db = await getDbOrThrow()
    const rows = await db.select({ id: unggahans.id, providerId: unggahans.providerId }).from(unggahans).where(inArray(unggahans.id, parsed.value.ids))
    if (rows.some((row) => row.providerId === 'buffer')) {
      return NextResponse.json({ error: 'Gunakan Sync per Unggahan untuk Buffer; UI memproses pilihan dengan concurrency terbatas' }, { status: 400 })
    }
    await queueRefresh(db, parsed.value.ids)
    return NextResponse.json({ ok: true, status: 'queued' })
  } catch (error) {
    console.error('POST uploaded bulk refresh failed:', error)
    return NextResponse.json({ error: 'Failed to queue refresh' }, { status: 500 })
  }
}
