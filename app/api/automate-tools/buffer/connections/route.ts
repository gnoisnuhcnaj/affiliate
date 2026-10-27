import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { listBufferConnections, saveBufferConnectionEntry } from '@/lib/buffer-connections'

export async function GET() {
  const gate = await requirePagePermission('/accounts', 'view')
  if (!gate.ok) return gate.response
  return NextResponse.json({ connections: await listBufferConnections(await getDbOrThrow(), { readOnly: true }) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  const auth = await requirePagePermission('/accounts', 'manage')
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
