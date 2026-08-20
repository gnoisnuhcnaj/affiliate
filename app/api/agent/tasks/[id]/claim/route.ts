import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { claimTask } from '@/lib/api-tasks'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const { id } = await params
  const db = await getDbOrThrow()
  const ok = await claimTask(db, id)
  if (!ok) return NextResponse.json({ error: 'task not in assigned state' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
