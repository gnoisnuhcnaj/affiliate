import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { listStaffMembers } from '@/lib/api-team'

export const dynamic = 'force-dynamic'

/** Active staff only — the candidate pool for Content PIC dropdowns. */
export async function GET() {
  try {
    const db = await getDbOrThrow()
    const staff = await listStaffMembers(db)
    return NextResponse.json({ staff })
  } catch (error) {
    console.error('GET team/staff failed:', error)
    return NextResponse.json({ error: 'Failed to fetch staff members' }, { status: 500 })
  }
}
