import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { getPublicationView, unlockPublication } from '@/lib/publication-draft'

/**
 * POST /api/auto-schedule/publications/[contentId]/unlock — release a lock.
 *
 * Admin-only, because unlocking is not ordinary editing: once a platform has
 * published, the stored copy no longer matches what went out, so this exists to
 * correct a mistake that would otherwise be permanent.
 *
 * The frozen snapshot is cleared too — keeping it would let a later stage
 * publish from a copy that no longer matches the draft it came from.
 */
export async function POST(request: Request, context: { params: Promise<{ contentId: string }> }) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const auth = await requirePagePermission('/content', 'manage')
  if (!auth.ok) return auth.response

  const { contentId } = await context.params

  try {
    const db = await getDbOrThrow()
    await unlockPublication(db, contentId)
    const view = await getPublicationView(db, contentId)
    if (!view) return NextResponse.json({ error: 'Content tidak ditemukan' }, { status: 404 })
    return NextResponse.json(view)
  } catch (error) {
    console.error('POST publication unlock failed:', error)
    return NextResponse.json({ error: 'Gagal membuka kunci materi' }, { status: 500 })
  }
}
