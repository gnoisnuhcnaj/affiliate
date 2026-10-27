import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { getPublicationView, sanitizeCommentBlocks, savePublication } from '@/lib/publication-draft'

/**
 * GET/PATCH the shared publication draft for one Content.
 *
 * The draft is shared by every target platform, so it is addressed by Content
 * alone — there is deliberately no per-platform or per-row variant, which is
 * what stops the same Content going out with two different captions.
 */

export async function GET(_request: Request, context: { params: Promise<{ contentId: string }> }) {
  const denied = await requirePagePermission('/content', 'view')
  if (!denied.ok) return denied.response

  const { contentId } = await context.params
  try {
    const db = await getDbOrThrow()
    const view = await getPublicationView(db, contentId)
    if (!view) return NextResponse.json({ error: 'Content tidak ditemukan' }, { status: 404 })
    return NextResponse.json(view)
  } catch (error) {
    console.error('GET publication failed:', error)
    return NextResponse.json({ error: 'Gagal memuat materi publikasi' }, { status: 500 })
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ contentId: string }> }) {
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response

  const { contentId } = await context.params
  const body = (await request.json().catch(() => null)) as {
    caption?: unknown
    commentText?: unknown
    commentBlocks?: unknown
    expectedRevision?: unknown
  } | null

  // Unsupported write fields are rejected outright rather than ignored: a client
  // that thinks it can set the link list would otherwise believe it succeeded.
  if (body && ('links' in body || 'snapshot' in body || 'lockedAt' in body)) {
    return NextResponse.json(
      { error: 'Field ini tidak bisa diubah dari browser' },
      { status: 400 },
    )
  }

  const caption = typeof body?.caption === 'string' ? body.caption : null
  const commentText = typeof body?.commentText === 'string' ? body.commentText : null
  const expectedRevision = typeof body?.expectedRevision === 'number' ? body.expectedRevision : null

  if (caption === null || commentText === null) {
    return NextResponse.json({ error: 'Caption dan komentar wajib diisi' }, { status: 400 })
  }
  if (expectedRevision === null) {
    return NextResponse.json({ error: 'Versi materi tidak terbaca — muat ulang halaman' }, { status: 400 })
  }

  try {
    const db = await getDbOrThrow()
    const saved = await savePublication(db, contentId, {
      caption,
      commentText,
      commentBlocks: sanitizeCommentBlocks(body?.commentBlocks) ?? undefined,
      expectedRevision,
    })
    const view = await getPublicationView(db, contentId)
    return NextResponse.json({ ...saved, ...view })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan materi publikasi'
    // A stale or locked draft is a conflict, not a bad request: the client has
    // to refetch before it can meaningfully retry.
    const status = /terkunci|sudah berubah/i.test(message) ? 409 : 400
    return NextResponse.json({ error: message }, { status })
  }
}
