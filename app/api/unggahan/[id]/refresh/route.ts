import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { queueRefresh } from '@/lib/api-unggahan-metrics'

export const dynamic = 'force-dynamic'

/** Staff trigger: queue one Unggahan for engagement measurement. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireRole('editor')
    if (!auth.ok) return auth.response

    const db = await getDbOrThrow()
    const { id } = await params
    await queueRefresh(db, [id])
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('POST unggahan refresh failed:', error)
    return NextResponse.json({ error: 'Failed to queue refresh' }, { status: 500 })
  }
}
