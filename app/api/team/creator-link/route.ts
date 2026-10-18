import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { legacyCreatorOptions, linkLegacyCreator } from '@/lib/team-creator-link'
export async function GET() {
  const gate = await requireRole('admin'); if (!gate.ok) return gate.response
  return NextResponse.json(await legacyCreatorOptions(await getDbOrThrow()), { headers: { 'Cache-Control': 'no-store' } })
}
export async function POST(request: Request) {
  const gate = await requireRole('admin'); if (!gate.ok) return gate.response
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const body: { creatorId?: unknown; targetId?: unknown; kind?: unknown } | null = await request.json().catch(() => null)
  if (!body || typeof body.creatorId !== 'string' || typeof body.targetId !== 'string' || !['staff', 'freelance'].includes(String(body.kind))) return NextResponse.json({ error: 'Pilih Creator lama dan anggota Team' }, { status: 400 })
  try { await linkLegacyCreator(await getDbOrThrow(), body.creatorId, body.targetId, body.kind as 'staff' | 'freelance'); return NextResponse.json({ ok: true }) }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Gagal menghubungkan' }, { status: 409 }) }
}
