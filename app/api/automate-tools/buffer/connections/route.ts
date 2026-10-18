import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth, requireRole } from '@/lib/api-auth-middleware'
import { listBufferConnections, saveBufferConnectionEntry } from '@/lib/buffer-connections'

export async function GET() {
  const denied = await requireAuth()
  if (denied) return denied
  return NextResponse.json({ connections: await listBufferConnections(await getDbOrThrow()) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  const auth = await requireRole('admin')
  if (!auth.ok) return auth.response
  const body: { apiKey?: unknown; organizationId?: unknown; id?: unknown; expectedRevision?: unknown } | null = await request.json().catch(() => null)
  if (typeof body?.apiKey !== 'string' || !body.apiKey.trim() || body.apiKey.length > 4096 || typeof body.organizationId !== 'string' || !body.organizationId.trim() || (body.id !== undefined && (typeof body.id !== 'string' || typeof body.expectedRevision !== 'number' || !Number.isInteger(body.expectedRevision)))) return NextResponse.json({ error: 'Periksa API key dan pilih organisasi' }, { status: 400 })
  try {
    const connection = await saveBufferConnectionEntry(await getDbOrThrow(), { apiKey: body.apiKey, organizationId: body.organizationId, id: typeof body.id === 'string' ? body.id : undefined, expectedRevision: typeof body.expectedRevision === 'number' ? body.expectedRevision : undefined })
    return NextResponse.json({ connection })
  } catch {
    return NextResponse.json({ error: 'Koneksi tidak dapat disimpan; organisasi mungkin sudah terdaftar, key/izin salah, atau versi berubah' }, { status: 409 })
  }
}
