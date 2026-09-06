import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { recordManual } from '@/lib/api-auto-schedule'

/**
 * POST /api/auto-schedule/report-manual — record (or correct) a queue row that
 * was uploaded by hand.
 *
 * Open to EVERY platform while the row is still waiting, not only to platforms
 * no engine can post (ADR-0023): a Threads row the engine keeps failing had no
 * way out but retrying. The Unggahan is created and the row completes in ONE
 * request, so a row can never end up "recorded but still queued" or the reverse.
 *
 * Every rule lives in `lib/` — see the note at the call below.
 */
export async function POST(request: Request) {
  const auth = await requireRole('editor')
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as {
    id?: unknown
    link?: unknown
    uploadedAt?: unknown
    caption?: unknown
    music?: unknown
    notes?: unknown
    picMemberId?: unknown
  } | null
  const id = typeof body?.id === 'string' ? body.id : ''
  const link = typeof body?.link === 'string' ? body.link.trim() : ''
  if (!id) return NextResponse.json({ error: 'Baris wajib dipilih' }, { status: 400 })
  if (!link) return NextResponse.json({ error: 'Link unggahan wajib diisi' }, { status: 400 })

  const db = await getDbOrThrow()
  try {
    // All the rules live in `lib/` so they are tested — no test in this repo
    // imports a route handler, so logic written here is logic unverified.
    const { unggahanId } = await recordManual(db, id, {
      link,
      uploadedAt: typeof body?.uploadedAt === 'string' ? body.uploadedAt : undefined,
      caption: typeof body?.caption === 'string' ? body.caption : undefined,
      music: typeof body?.music === 'string' ? body.music : undefined,
      notes: typeof body?.notes === 'string' ? body.notes : undefined,
      picMemberId: typeof body?.picMemberId === 'string' ? body.picMemberId : null,
    })
    return NextResponse.json({ ok: true, unggahanId })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mencatat unggahan'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
