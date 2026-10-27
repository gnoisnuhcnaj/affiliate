import { NextResponse } from 'next/server'
import { nanoid } from 'nanoid'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { r2Configured, createVideoUpload, presignVideoParts } from '@/lib/r2'
import { getDbOrThrow } from '@/db'
import { stagedMediaUploads } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { stagedObjectKey } from '@/lib/media-object-key'
import { PART_SIZE_BYTES, planParts, validateVideoDeclaration, videoExtensionFor } from '@/lib/video-upload'

export const dynamic = 'force-dynamic'

/**
 * Start a client→bucket multipart upload for a reel: returns presigned PUT
 * URLs for every part (sized by lib/video-upload). No DB state — the storage
 * key is only persisted once POST /api/contents succeeds with the form.
 */
export async function POST(request: Request) {
  try {
    const auth = await requirePagePermission('/content', 'edit')
    if (!auth.ok) return auth.response

    if (!r2Configured()) {
      return NextResponse.json({ error: 'Object storage belum dikonfigurasi di server' }, { status: 503 })
    }
    const body = (await request.json().catch(() => null)) as
      | { size?: number; contentType?: string }
      | null
    const size = Number(body?.size ?? 0)
    const contentType = body?.contentType ?? ''

    const validationError = validateVideoDeclaration(contentType, size)
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    const key = stagedObjectKey(nanoid(), nanoid(), videoExtensionFor(contentType))
    const db = await getDbOrThrow()
    await db.insert(stagedMediaUploads).values({ key, ownerId: auth.member.id, status: 'initiating', metadata: { mime: contentType, size, kind: 'video' } })
    const uploadId = await createVideoUpload(key, contentType)
    await db.update(stagedMediaUploads).set({ uploadId, status: 'uploading', updatedAt: new Date().toISOString() }).where(eq(stagedMediaUploads.key, key))
    const parts = planParts(size)
    const urls = await presignVideoParts(
      key,
      uploadId,
      parts.map((p) => p.partNumber),
    )
    return NextResponse.json({ key, uploadId, partSize: PART_SIZE_BYTES, urls }, { status: 201 })
  } catch (error) {
    console.error('POST videos/initiate failed:', error)
    return NextResponse.json({ error: 'Failed to initiate video upload' }, { status: 500 })
  }
}
