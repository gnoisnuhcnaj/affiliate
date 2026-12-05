import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { syncUnggahan } from '@/lib/unggahan-sync'

export const dynamic = 'force-dynamic'

/** Staff trigger: queue one Unggahan for engagement measurement. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePagePermission('/uploaded', 'edit')
    if (!auth.ok) return auth.response

    const db = await getDbOrThrow()
    const { id } = await params
    const result = await syncUnggahan(db, id)
    return NextResponse.json({ ok: result.status !== 'fail' && result.status !== 'not_found', ...result }, { status: result.status === 'not_found' ? 404 : 200 })
  } catch (error) {
    console.error('POST uploaded refresh failed:', error)
    return NextResponse.json({ error: 'Failed to queue refresh' }, { status: 500 })
  }
}
