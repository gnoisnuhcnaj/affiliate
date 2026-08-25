import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { parseUnggahanMetricsReport } from '@/lib/api-inputs'
import { completeRefresh, recordSnapshot } from '@/lib/api-unggahan-metrics'

export const dynamic = 'force-dynamic'

/**
 * Report measured engagement numbers for one Unggahan. Generic ingest — any
 * numeric platform key is stored, so a future automation can replace Hermes
 * without schema changes. A successful report clears the queued flag.
 */
export async function POST(request: Request) {
  try {
    if (!verifyAgentAuth(request)) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    }
    const body = await request.json().catch(() => null)
    const parsed = parseUnggahanMetricsReport(body)
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

    const db = await getDbOrThrow()
    const result = await recordSnapshot(
      db,
      parsed.value.id,
      parsed.value.metrics,
      'agent',
      parsed.value.measuredAt,
    )
    if (!result) return NextResponse.json({ error: 'unggahan tidak ditemukan' }, { status: 404 })
    await completeRefresh(db, parsed.value.id)
    return NextResponse.json({ ok: true, delta: result.delta }, { status: 201 })
  } catch (error) {
    console.error('POST /api/agent/unggahan-metrics/report error:', error)
    return NextResponse.json({ error: 'Failed to report metrics' }, { status: 500 })
  }
}
