import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireOwnedStagedMedia } from '@/lib/staged-media'
import { stagedMediaUploads } from '@/db/schema'
import { and, eq, isNull } from 'drizzle-orm'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { abortVideoUpload } from '@/lib/r2'
import { safeVideoKey } from '@/lib/video-upload'

export const dynamic = 'force-dynamic'

/**
 * Cancel an in-flight multipart upload so no orphaned parts stay billed in
 * the bucket. Best-effort — called on upload failure or dialog cancel.
 */
export async function POST(request: Request) {
  try {
    const auth = await requirePagePermission('/content', 'edit')
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => null)) as { key?: string; uploadId?: string } | null
    if (!body?.key || !body.uploadId || !safeVideoKey(body.key)) {
      return NextResponse.json({ error: 'Payload abort tidak valid' }, { status: 400 })
    }
    if (body.key.includes('/')) {
      try {
        const db = await getDbOrThrow()
        await requireOwnedStagedMedia(db, body.key, auth.member.id, body.uploadId)
        const claimed = await db.update(stagedMediaUploads).set({ status: 'aborting' }).where(and(eq(stagedMediaUploads.key, body.key), eq(stagedMediaUploads.ownerId, auth.member.id), eq(stagedMediaUploads.status, 'uploading'), isNull(stagedMediaUploads.operationId))).returning()
        if (claimed.length !== 1) throw new Error('Upload sedang dipakai')
      }
      catch { return NextResponse.json({ error: 'Upload tidak dapat diakses' }, { status: 403 }) }
    }
    await abortVideoUpload(body.key, body.uploadId)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('POST videos/abort failed:', error)
    return NextResponse.json({ error: 'Failed to abort video upload' }, { status: 500 })
  }
}
