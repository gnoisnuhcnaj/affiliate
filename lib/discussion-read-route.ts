import 'server-only'
import { NextResponse } from 'next/server'
import type { DbConnection } from '@/db'
import { readAuthJson, sameOriginMutation } from './auth/request-security'
import { markDiscussionRead, type DiscussionViewer } from './discussion-unread'

export async function discussionReadPost(request: Request, db: DbConnection, submissionId: string, viewer: DiscussionViewer) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const body = await readAuthJson(request, 1024)
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
    Object.keys(body).some((key) => !['revisionId', 'throughMessageId'].includes(key)) ||
    !('revisionId' in body) || typeof body.revisionId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(body.revisionId) ||
    !('throughMessageId' in body) || typeof body.throughMessageId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(body.throughMessageId)) {
    return NextResponse.json({ error: 'Pesan/versi tidak valid' }, { status: 400 })
  }
  try {
    return NextResponse.json(await markDiscussionRead(db, submissionId, body.revisionId, body.throughMessageId, viewer), { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Diskusi tidak tersedia' }, { status: 404 })
  }
}
