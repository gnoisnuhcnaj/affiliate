import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { reportPosting } from '@/lib/api-postings'
import { parsePostingsInput } from '@/lib/api-inputs'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const parsed = parsePostingsInput(body)
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 })
  }

  const db = await getDbOrThrow()
  const ok = await reportPosting(db, parsed.value)
  if (!ok) return NextResponse.json({ error: 'task not in assigned state' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
