import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { parseUnggahanMetricsQueueInput } from '@/lib/api-inputs'
import { queueRefresh } from '@/lib/api-unggahan-metrics'

export const dynamic = 'force-dynamic'

/** Bulk staff trigger: queue several Unggahan for measurement in one click. */
export async function POST(request: Request) {
  try {
    const auth = await requireRole('editor')
    if (!auth.ok) return auth.response

    const body = await request.json().catch(() => null)
    const parsed = parseUnggahanMetricsQueueInput(body)
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

    const db = await getDbOrThrow()
    await queueRefresh(db, parsed.value.ids)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('POST unggahan bulk refresh failed:', error)
    return NextResponse.json({ error: 'Failed to queue refresh' }, { status: 500 })
  }
}
