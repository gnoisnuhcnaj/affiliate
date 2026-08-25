import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { reportHunt } from '@/lib/api-hunts'
import { parseHuntsInput } from '@/lib/api-inputs'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const parsed = parseHuntsInput(body)
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 })
  }

  const db = await getDbOrThrow()
  const result = await reportHunt(db, parsed.value)
  return NextResponse.json(result)
}
