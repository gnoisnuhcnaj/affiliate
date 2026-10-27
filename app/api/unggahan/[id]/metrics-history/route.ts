import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { listSnapshots } from '@/lib/api-unggahan-metrics'

export const dynamic = 'force-dynamic'

/** Snapshot history of one Unggahan, newest first — powers the detail sheet. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requirePagePermission('/uploaded', 'view')
    if (!gate.ok) return gate.response

    const db = await getDbOrThrow()
    const { id } = await params
    const snapshots = await listSnapshots(db, id)
    return NextResponse.json({ snapshots })
  } catch (error) {
    console.error('GET unggahan metrics history failed:', error)
    return NextResponse.json({ error: 'Failed to fetch metric history' }, { status: 500 })
  }
}
