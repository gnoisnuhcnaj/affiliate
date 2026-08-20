import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { reportHunt } from '@/lib/api-hunts'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const body = (await request.json().catch(() => null)) as {
    postUrl?: string
    authorUsername?: string
    postText?: string
    postedAt?: string
    metrics?: { likes?: number; replies?: number; reposts?: number; quotes?: number }
  } | null

  if (!body?.postUrl || !body.authorUsername) {
    return NextResponse.json({ error: 'postUrl and authorUsername are required' }, { status: 400 })
  }

  const db = await getDbOrThrow()
  const result = await reportHunt(db, {
    postUrl: body.postUrl,
    authorUsername: body.authorUsername,
    postText: body.postText,
    postedAt: body.postedAt,
    metrics: body.metrics,
  })
  return NextResponse.json(result)
}
