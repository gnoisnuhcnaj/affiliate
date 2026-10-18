import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth, requireRole } from '@/lib/api-auth-middleware'
import { createTag, listTags } from '@/lib/api-tags'

export async function GET() {
  const denied = await requireAuth()
  if (denied) return denied
  return NextResponse.json({ tags: await listTags(await getDbOrThrow()) }, { headers: { 'Cache-Control': 'no-store' } })
}
export async function POST(request: Request) {
  const auth = await requireRole('admin')
  if (!auth.ok) return auth.response
  const body: { name?: unknown; color?: unknown } | null = await request.json().catch(() => null)
  if (typeof body?.name !== 'string' || typeof body.color !== 'string') return NextResponse.json({ error: 'Nama dan warna Tag wajib diisi' }, { status: 400 })
  try { return NextResponse.json(await createTag(await getDbOrThrow(), { name: body.name, color: body.color }), { status: 201 }) }
  catch { return NextResponse.json({ error: 'Tag tidak valid atau nama sudah terdaftar' }, { status: 400 }) }
}
