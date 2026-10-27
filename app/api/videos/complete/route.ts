import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { stagedMediaUploads } from '@/db/schema'
import { and, eq, isNull } from 'drizzle-orm'
import { requireOwnedStagedMedia } from '@/lib/staged-media'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { completeVideoUpload } from '@/lib/r2'
import { safeVideoKey } from '@/lib/video-upload'

export const dynamic = 'force-dynamic'

/** Seal a multipart upload after all parts are PUT. Returns the storage key. */
export async function POST(request: Request) {
  try {
    const auth = await requirePagePermission('/content', 'edit')
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => null)) as
      | { key?: string; uploadId?: string; parts?: Array<{ partNumber?: number; etag?: string }> }
      | null
    if (!body?.key || !body.uploadId || !safeVideoKey(body.key)) {
      return NextResponse.json({ error: 'Payload complete tidak valid' }, { status: 400 })
    }
    const db = await getDbOrThrow()
    if (body.key.includes('/')) {
      try { await requireOwnedStagedMedia(db, body.key, auth.member.id, body.uploadId) }
      catch { return NextResponse.json({ error: 'Upload tidak dapat diakses' }, { status: 403 }) }
    }
    const parts = (body.parts ?? [])
      .filter((p): p is { partNumber: number; etag: string } =>
        typeof p.partNumber === 'number' && Number.isInteger(p.partNumber) && p.partNumber >= 1 && typeof p.etag === 'string' && p.etag.length > 0,
      )
      .map((p) => ({ ETag: p.etag, PartNumber: p.partNumber }))
      .sort((a, b) => a.PartNumber - b.PartNumber)
    if (parts.length === 0 || parts.length > 10000) {
      return NextResponse.json({ error: 'Daftar part tidak valid' }, { status: 400 })
    }

    if (body.key.includes('/')) {
      const claimed = await db.update(stagedMediaUploads).set({ status: 'completing' }).where(and(eq(stagedMediaUploads.key, body.key), eq(stagedMediaUploads.ownerId, auth.member.id), eq(stagedMediaUploads.status, 'uploading'), isNull(stagedMediaUploads.operationId))).returning()
      if (claimed.length !== 1) return NextResponse.json({ error: 'Upload sedang diproses atau sudah selesai' }, { status: 409 })
    }
    try {
      await completeVideoUpload(body.key, body.uploadId, parts)
      if (body.key.includes('/')) await db.update(stagedMediaUploads).set({ status: 'ready', updatedAt: new Date().toISOString() }).where(eq(stagedMediaUploads.key, body.key))
    } catch (error) {
      console.error('CompleteMultipartUpload rejected:', error)
      return NextResponse.json({ error: 'Provider menolak penyelesaian upload' }, { status: 400 })
    }
    return NextResponse.json({ filename: body.key }, { status: 201 })
  } catch (error) {
    console.error('POST videos/complete failed:', error)
    return NextResponse.json({ error: 'Failed to complete video upload' }, { status: 500 })
  }
}
