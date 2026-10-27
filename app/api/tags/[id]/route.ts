import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { updateTag } from '@/lib/api-tags'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePagePermission('/content', 'manage')
  if (!auth.ok) return auth.response
  const body: { name?: unknown; color?: unknown; archived?: unknown; expectedRevision?: unknown } | null = await request.json().catch(() => null)
  if (!body || typeof body.expectedRevision !== 'number' || !Number.isInteger(body.expectedRevision) || (body.name !== undefined && typeof body.name !== 'string') || (body.color !== undefined && typeof body.color !== 'string') || (body.archived !== undefined && typeof body.archived !== 'boolean')) return NextResponse.json({ error: 'Data Tag tidak valid' }, { status: 400 })
  try {
    return NextResponse.json(await updateTag(await getDbOrThrow(), (await params).id, { name: typeof body.name === 'string' ? body.name : undefined, color: typeof body.color === 'string' ? body.color : undefined, archived: typeof body.archived === 'boolean' ? body.archived : undefined, expectedRevision: body.expectedRevision }))
  } catch { return NextResponse.json({ error: 'Tag tidak valid, nama sudah terdaftar, atau data sudah berubah' }, { status: 409 }) }
}
