import 'server-only'
import { NextResponse } from 'next/server'
import { submissionHistory } from './creator-space-submissions'
import type { DbConnection } from '@/db'
import { getPhoto, getVideoStream } from './r2'
import { and, desc, eq } from 'drizzle-orm'
import { creatorSpaceImportAttempts } from '@/db/schema'
import { creatorSpaceSnapshotImport } from './creator-space-import-types'

/** Public DTOs expose authorized routes, never bucket keys. */
export function creatorSpaceHistoryResponse<T extends { revisions: Array<{ id: string; sequence?: number; driveUrl?: string; mediaSnapshot?: { media: Array<{ name: string; kind: 'photo' | 'video'; sourceFileId?: string }> } | null }> }>(history: T, submissionId: string, mode: 'creator' | 'staff') {
  const base = mode === 'creator' ? 'submissions' : 'review'
  return { ...history, revisions: history.revisions.map(({ mediaSnapshot, ...revision }, revisionIndex) => ({
    ...revision,
    ...(mediaSnapshot ? { media: mediaSnapshot.media.map((item, index) => ({ name: item.name, kind: item.kind, ...(revisionIndex > 0 ? { changed: item.sourceFileId !== history.revisions[revisionIndex - 1].mediaSnapshot?.media[index]?.sourceFileId } : {}), ...(item.sourceFileId ? { url: `https://drive.google.com/file/d/${item.sourceFileId}/preview`, sourceUrl: `https://drive.google.com/file/d/${item.sourceFileId}/view` } : { url: `/api/creator-space/${base}/${encodeURIComponent(submissionId)}/media/${encodeURIComponent(revision.id)}/${index + 1}` }) })) } : {}),
  })) }
}

export async function creatorSpaceMediaResponse(db: DbConnection, request: Request, submissionId: string, revisionId: string, slot: string, ownerId?: string) {
  if (!/^[1-9]\d?$/.test(slot)) return new NextResponse('Media tidak ditemukan', { status: 404 })
  let history
  try { history = await submissionHistory(db, submissionId, ownerId) }
  catch { return new NextResponse('Media tidak ditemukan', { status: 404 }) }
  const revision = history.revisions.find(item => item.id === revisionId)
  let item = revision?.mediaSnapshot?.media[Number(slot) - 1]
  if (revision?.mediaSnapshot?.format === 'creator-space-links-v1') {
    // Storage preview is used only in Add to Library after explicit transfer.
    const attempts = await db.select().from(creatorSpaceImportAttempts).where(and(eq(creatorSpaceImportAttempts.submissionId, submissionId), eq(creatorSpaceImportAttempts.status, 'ready'))).orderBy(desc(creatorSpaceImportAttempts.createdAt))
    const staged = attempts.map(attempt => creatorSpaceSnapshotImport(attempt.snapshot)).find(snapshot => snapshot?.sourceRevisionId === revisionId && snapshot.mediaSnapshot.format !== 'creator-space-links-v1')
    item = staged?.mediaSnapshot.media[Number(slot) - 1]
  }
  if (!item || !item.key) return new NextResponse('Media tidak ditemukan', { status: 404 })
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
  try {
    if (item.kind === 'video') {
      const video = await getVideoStream(item.key, request.headers.get('range'))
      if (!video) return new NextResponse('Media tidak ditemukan', { status: 404 })
      headers.set('Content-Type', video.contentType)
      headers.set('Accept-Ranges', 'bytes')
      if (video.contentLength !== undefined) headers.set('Content-Length', String(video.contentLength))
      if (video.contentRange) headers.set('Content-Range', video.contentRange)
      return new NextResponse(video.body, { status: video.contentRange ? 206 : 200, headers })
    }
    const photo = await getPhoto(item.key)
    if (!photo) return new NextResponse('Media tidak ditemukan', { status: 404 })
    headers.set('Content-Type', photo.contentType)
    return new NextResponse(Buffer.from(photo.bytes), { headers })
  } catch { return new NextResponse('Media belum dapat dibaca dari storage', { status: 502, headers }) }
}
