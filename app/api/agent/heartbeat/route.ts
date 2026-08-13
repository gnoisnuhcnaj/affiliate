import { NextResponse } from 'next/server'
import { db } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { logActivity } from '@/lib/activity-log'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  await logActivity(db, 'heartbeat')
  return NextResponse.json({ ok: true })
}
