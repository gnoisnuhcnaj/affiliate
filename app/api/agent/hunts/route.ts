import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { reportHunt, safeHttpUrl } from '@/lib/api-hunts'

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
  // Stored-XSS gate: only http(s) URLs are stored (rendered as hrefs in the UI).
  const postUrl = safeHttpUrl(body.postUrl)
  if (!postUrl) {
    return NextResponse.json({ error: 'postUrl harus URL http(s) yang valid' }, { status: 400 })
  }

  const db = await getDbOrThrow()
  const result = await reportHunt(db, {
    postUrl,
    authorUsername: body.authorUsername.slice(0, 100),
    postText: body.postText?.slice(0, 5000),
    postedAt: body.postedAt,
    metrics: body.metrics,
  })
  return NextResponse.json(result)
}
