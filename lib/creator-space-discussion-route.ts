import 'server-only'
import { NextResponse } from 'next/server'
import type { DbConnection } from '@/db'
import { sameOriginMutation } from './auth/request-security'
import { parseDiscussionFrameAttachment } from './creator-space-types'
import { listDiscussionMessages, postDiscussionMessage, type DiscussionAuthor } from './creator-space-discussion'
import { discussionPrincipalKey } from './creator-space-storage'
import { discardDiscussionFrame, snapshotDiscussionFrame } from './discussion-frame-snapshot'
export async function discussionGet(request: Request, db: DbConnection, id: string, ownerId?: string, viewer?: { kind: DiscussionAuthor['kind']; id: string }) {
  const params = new URL(request.url).searchParams
  const cursor = params.get('cursor') ?? undefined
  const revisionId = params.get('revisionId') ?? undefined
  if (revisionId !== undefined && !/^[A-Za-z0-9_-]{1,200}$/.test(revisionId)) return NextResponse.json({ error: 'Versi tidak valid' }, { status: 400 })
  if (cursor && cursor.length > 1000) return NextResponse.json({ error: 'Cursor tidak valid' }, { status: 400 })
  try { return NextResponse.json(await listDiscussionMessages(db, id, { ownerId, cursor, revisionId, viewer: ownerId ? { kind: 'creator', id: ownerId } : viewer }), { headers: { 'Cache-Control': 'no-store' } }) }
  catch { return NextResponse.json({ error: 'Diskusi tidak ditemukan atau cursor tidak valid' }, { status: 404 }) }
}
export async function discussionPost(request: Request, db: DbConnection, id: string, author: DiscussionAuthor) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const body: { body?: unknown; revisionId?: unknown; requestId?: unknown; replyToMessageId?: unknown; attachment?: unknown } | null = await request.json().catch(() => null)
  const parsedAttachment = body?.attachment === undefined || body?.attachment === null ? null : parseDiscussionFrameAttachment(body.attachment)
  if (!body || Object.keys(body).some((key) => !['body', 'revisionId', 'requestId', 'replyToMessageId', 'attachment'].includes(key)) || typeof body.body !== 'string' || typeof body.revisionId !== 'string' || typeof body.requestId !== 'string' || (body.replyToMessageId != null && (typeof body.replyToMessageId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(body.replyToMessageId))) || (body.attachment != null && !parsedAttachment)) return NextResponse.json({ error: 'Pesan/versi tidak valid' }, { status: 400 })
  // Snapshot outside the DB transaction so no lock is held during network I/O.
  const snapshotKey = await snapshotDiscussionFrame({ attachment: parsedAttachment, submissionId: id, authorKey: discussionPrincipalKey(author.kind, author.id), requestId: body.requestId })
  try {
    const result = await postDiscussionMessage(db, id, { body: body.body, revisionId: body.revisionId, requestId: body.requestId, replyToMessageId: typeof body.replyToMessageId === 'string' ? body.replyToMessageId : null, attachment: parsedAttachment, snapshotKey }, author)
    await discardDiscussionFrame(snapshotKey, result.storedSnapshotKey)
    return NextResponse.json({ id: result.id }, { status: 201 })
  } catch {
    await discardDiscussionFrame(snapshotKey)
    return NextResponse.json({ error: 'Pesan gagal disimpan; periksa akses, isi, dan versi kiriman' }, { status: 409 })
  }
}
