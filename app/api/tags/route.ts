import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { createTag, listTags } from '@/lib/api-tags'

export async function GET() {
  const gate = await requirePagePermission('/content', 'view')
  if (!gate.ok) return gate.response
  return NextResponse.json({ tags: await listTags(await getDbOrThrow()) }, { headers: { 'Cache-Control': 'no-store' } })
}
export async function POST(request: Request) {
  const auth = await requirePagePermission('/content', 'manage')
  if (!auth.ok) return auth.response
  const body: { name?: unknown; color?: unknown } | null = await request.json().catch(() => null)
  if (typeof body?.name !== 'string' || typeof body.color !== 'string') return NextResponse.json({ error: 'Nama dan warna Tag wajib diisi' }, { status: 400 })
  try { return NextResponse.json(await createTag(await getDbOrThrow(), { name: body.name, color: body.color }), { status: 201 }) }
  catch { return NextResponse.json({ error: 'Tag tidak valid atau nama sudah terdaftar' }, { status: 400 }) }
}
