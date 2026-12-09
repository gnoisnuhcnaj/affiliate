import { sameOriginMutation, readAuthJson } from '@/lib/auth/request-security'
import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sessionSecret } from '@/lib/session-config'
import { reviewSubmission, submissionHistory } from '@/lib/creator-space-submissions'
import { creatorSpaceHistoryResponse } from '@/lib/creator-space-media-response'
import { parseDiscussionFrameAttachment } from '@/lib/creator-space-types'
import { discardDiscussionFrame, snapshotDiscussionFrame } from '@/lib/discussion-frame-snapshot'
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePagePermission('/creator-space', 'view'); if (!gate.ok) return gate.response
  try { const id = (await params).id; return NextResponse.json(creatorSpaceHistoryResponse(await submissionHistory(await getDbOrThrow(), id), id, 'staff'), { headers: { 'Cache-Control': 'no-store' } }) }
  catch { return NextResponse.json({ error: 'Kiriman tidak ditemukan' }, { status: 404 }) }
}
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePagePermission('/creator-space', 'edit'); if (!gate.ok) return gate.response
  if (!sessionSecret()) return NextResponse.json({ error: 'Login staff terdaftar diperlukan untuk mengirim review ke chat' }, { status: 403 })
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const parsed = await readAuthJson(request)
  const body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as { requestId?: unknown; decision?: unknown; reason?: unknown; expectedRevision?: unknown; attachment?: unknown } : null
  const parsedAttachment = body?.attachment === undefined || body?.attachment === null ? null : parseDiscussionFrameAttachment(body.attachment)
  if (!body || Object.keys(body).some((key) => !['requestId', 'decision', 'reason', 'expectedRevision', 'attachment'].includes(key)) || typeof body.requestId !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(body.requestId) || !['approved', 'rejected'].includes(String(body.decision)) || typeof body.reason !== 'string' || typeof body.expectedRevision !== 'number' || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 1 || (body.attachment != null && !parsedAttachment)) return NextResponse.json({ error: 'Keputusan/versi tidak valid' }, { status: 400 })
  const id = (await params).id
  // Snapshot outside the DB transaction so no lock is held during network I/O.
  const snapshotKey = await snapshotDiscussionFrame({ attachment: parsedAttachment, submissionId: id, authorKey: `staff:${gate.member.id}`, requestId: body.requestId })
  try {
    const result = await reviewSubmission(await getDbOrThrow(), id, { expectedRevision: body.expectedRevision, decision: body.decision as 'approved' | 'rejected', reason: body.reason, requestId: body.requestId, reviewerId: gate.member.id, reviewerName: gate.member.name, attachment: parsedAttachment, snapshotKey })
    await discardDiscussionFrame(snapshotKey, result.storedSnapshotKey)
    return NextResponse.json({ ok: true })
  }
  catch (error) { await discardDiscussionFrame(snapshotKey); return NextResponse.json({ error: error instanceof Error && !error.message.startsWith('Failed query:') ? error.message : 'Review dan chat belum tersimpan; periksa konfigurasi server sebelum mencoba ulang' }, { status: 409 }) }
}
