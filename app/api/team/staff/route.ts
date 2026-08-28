import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth } from '@/lib/api-auth-middleware'
import { listHumanMembers } from '@/lib/api-team'

export const dynamic = 'force-dynamic'

/**
 * Active humans only — the candidate pool for Content PIC dropdowns.
 * Legacy alias kept: the dashboard fetches /api/team/staff.
 */
export async function GET() {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const db = await getDbOrThrow()
    const humans = await listHumanMembers(db)
    return NextResponse.json({ staff: humans })
  } catch (error) {
    console.error('GET team/staff failed:', error)
    return NextResponse.json({ error: 'Failed to fetch staff members' }, { status: 500 })
  }
}
