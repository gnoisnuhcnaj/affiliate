import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { mediaRegistrationOperations } from '@/db/schema'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { reconcileMediaRegistration } from '@/lib/media-registration'

/** Operator-only, no copy/delete: reconcile verified targets after the writer is stopped. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePagePermission('/content', 'manage')
  if (!gate.ok) return gate.response
  const body: { writerStopped?: unknown } | null = await request.json().catch(() => null)
  if (body?.writerStopped !== true) return NextResponse.json({ error: 'Pastikan writer operasi sudah berhenti sebelum rekonsiliasi' }, { status: 400 })
  const db = await getDbOrThrow()
  const [operation] = await db.select().from(mediaRegistrationOperations).where(eq(mediaRegistrationOperations.id, (await params).id))
  if (!operation) return NextResponse.json({ error: 'Operasi tidak ditemukan' }, { status: 404 })
  try {
    const ready = await reconcileMediaRegistration(db, operation.id, operation.ownerId)
    return NextResponse.json({ ready, message: ready ? 'Target terverifikasi; ulangi registrasi yang sama.' : 'Target belum lengkap/terverifikasi. Tidak ada copy atau penghapusan dilakukan.' }, { status: ready ? 200 : 409, headers: { 'Cache-Control': 'no-store' } })
  } catch { return NextResponse.json({ error: 'Storage belum dapat diverifikasi; tidak ada copy atau penghapusan dilakukan' }, { status: 503 }) }
}
