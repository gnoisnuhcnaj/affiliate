import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { autoScheduleQueue } from '@/db/schema'
import { requireRole } from '@/lib/api-auth-middleware'
import { getQueueRow } from '@/lib/api-auto-schedule'

/**
 * PATCH /api/auto-schedule/[id] — edit one queued row before it is approved.
 *
 * Only the two fields the page exposes, and only while the row is still
 * actionable. Editing a caption after the post has gone out would mean the
 * stored caption no longer matches what was actually published.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole('editor')
  if (!auth.ok) return auth.response

  const { id } = await params
  const body = (await request.json().catch(() => null)) as
    | { caption?: unknown; scheduledFor?: unknown }
    | null
  if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

  const db = await getDbOrThrow()
  const row = await getQueueRow(db, id)
  if (!row) return NextResponse.json({ error: 'Baris tidak ditemukan' }, { status: 404 })

  if (row.status === 'progress' || row.status === 'completed') {
    return NextResponse.json(
      { error: 'Baris yang sudah dikirim tidak bisa diubah' },
      { status: 409 },
    )
  }

  const patch: { caption?: string; scheduledFor?: string; updatedAt: string } = {
    updatedAt: new Date().toISOString(),
  }

  if (body.caption !== undefined) {
    if (typeof body.caption !== 'string') {
      return NextResponse.json({ error: 'Caption tidak valid' }, { status: 400 })
    }
    const caption = body.caption.trim()
    if (!caption) return NextResponse.json({ error: 'Caption tidak boleh kosong' }, { status: 400 })
    patch.caption = caption
  }

  if (body.scheduledFor !== undefined) {
    if (typeof body.scheduledFor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.scheduledFor)) {
      return NextResponse.json({ error: 'Tanggal tidak valid' }, { status: 400 })
    }
    patch.scheduledFor = body.scheduledFor
  }

  await db.update(autoScheduleQueue).set(patch).where(eq(autoScheduleQueue.id, id))
  return NextResponse.json({ ok: true })
}
