import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireOwnedStagedMedia } from '@/lib/staged-media'
import { stagedMediaUploads } from '@/db/schema'
import { and, eq, isNull } from 'drizzle-orm'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { deletePhoto, r2Configured } from '@/lib/r2'
import { safeVideoKey } from '@/lib/video-upload'

export const dynamic = 'force-dynamic'

/**
 * Delete one already-SEALD video object that no content row refers to.
 *
 * This is the counterpart to /api/videos/abort. Abort cancels an IN-FLIGHT
 * multipart upload (parts are billed until aborted); discard removes a FINISHED
 * object, which is what we are stuck with once `complete` has run — at that
 * point the bytes are real and only a DeleteObject gets rid of them.
 *
 * When it happens: POST /api/videos/complete succeeds, then POST /api/contents
 * fails, and nothing ever records the key. Without this the object sits in the
 * bucket forever, billed and unreachable from the UI.
 *
 * Hardening notes:
 * - `requirePagePermission('/content', 'edit')` — never an anonymous delete endpoint.
 * - `safeVideoKey` — no path separators and only video extensions, so a crafted
 *   key cannot traverse out of the bucket's flat namespace.
 * - Best-effort DELETE semantics: an already-missing object is reported as
 *   gone rather than an error, since callers use this purely to clean up and a
 *   404 would only make them log noise.
 */
export async function DELETE(request: Request) {
  try {
    const auth = await requirePagePermission('/content', 'edit')
    if (!auth.ok) return auth.response

    if (!r2Configured()) {
      return NextResponse.json({ error: 'Object storage belum dikonfigurasi di server' }, { status: 503 })
    }

    const body = (await request.json().catch(() => null)) as { key?: string } | null
    if (!body?.key || !safeVideoKey(body.key)) {
      return NextResponse.json({ error: 'Kunci video tidak valid' }, { status: 400 })
    }

    // Legacy reads remain supported, but untracked objects cannot be deleted safely.
    if (!body.key.startsWith('staging/')) return NextResponse.json({ error: 'Hanya upload staging milik Anda yang dapat dibersihkan otomatis' }, { status: 403 })
    if (body.key.includes('/')) {
      try {
        const db = await getDbOrThrow()
        await requireOwnedStagedMedia(db, body.key, auth.member.id)
        const claimed = await db.update(stagedMediaUploads).set({ status: 'discarding' }).where(and(eq(stagedMediaUploads.key, body.key), eq(stagedMediaUploads.ownerId, auth.member.id), eq(stagedMediaUploads.status, 'ready'), isNull(stagedMediaUploads.operationId))).returning()
        if (claimed.length !== 1) throw new Error('Upload sedang dipakai')
      }
      catch { return NextResponse.json({ error: 'Upload tidak dapat dihapus' }, { status: 403 }) }
    }
    try {
      await deletePhoto(body.key)
      return NextResponse.json({ ok: true, deleted: true })
    } catch (error) {
      // S3 DeleteObject on a missing key is a no-op success, so reaching here
      // means a genuine provider failure — surface it, and let the caller log.
      console.error('discard video failed:', error)
      return NextResponse.json({ error: 'Gagal menghapus objek video' }, { status: 502 })
    }
  } catch (error) {
    console.error('DELETE videos/discard failed:', error)
    return NextResponse.json({ error: 'Failed to discard video object' }, { status: 500 })
  }
}
