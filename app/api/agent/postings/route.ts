import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { reportPosting } from '@/lib/api-postings'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const body = (await request.json().catch(() => null)) as {
    taskId?: string
    commentPermalink?: string
    captionUsed?: string
    postedAt?: string
    targetSnapshot?: unknown
  } | null

  if (!body?.taskId || !body.commentPermalink || !body.captionUsed || !body.postedAt) {
    return NextResponse.json({ error: 'taskId, commentPermalink, captionUsed, postedAt are required' }, { status: 400 })
  }

  const db = await getDbOrThrow()
  const ok = await reportPosting(db, {
    taskId: body.taskId,
    commentPermalink: body.commentPermalink,
    captionUsed: body.captionUsed,
    postedAt: body.postedAt,
    targetSnapshot: body.targetSnapshot,
  })
  if (!ok) return NextResponse.json({ error: 'task not in assigned state' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
