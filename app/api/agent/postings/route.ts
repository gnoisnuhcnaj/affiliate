import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { reportPosting } from '@/lib/api-postings'
import { safeHttpUrl } from '@/lib/api-hunts'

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
  // Normalize to UTC ISO: daily-limit math and ordering rely on lexicographic
  // comparison of postedAt, so raw agent strings with offsets break the quota.
  const postedAt = new Date(body.postedAt)
  if (Number.isNaN(postedAt.getTime())) {
    return NextResponse.json({ error: 'postedAt harus timestamp yang valid' }, { status: 400 })
  }
  const commentPermalink = body.commentPermalink.slice(0, 500)
  const captionUsed = body.captionUsed.slice(0, 5000)
  if (!safeHttpUrl(commentPermalink)) {
    return NextResponse.json({ error: 'commentPermalink harus URL http(s) yang valid' }, { status: 400 })
  }

  const db = await getDbOrThrow()
  const ok = await reportPosting(db, {
    taskId: body.taskId,
    commentPermalink: commentPermalink,
    captionUsed: captionUsed,
    postedAt: postedAt.toISOString(),
    targetSnapshot: body.targetSnapshot,
  })
  if (!ok) return NextResponse.json({ error: 'task not in assigned state' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
