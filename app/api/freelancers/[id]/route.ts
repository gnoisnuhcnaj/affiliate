import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { updateFreelancer } from '@/lib/api-freelancers'
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRole('admin'); if (!gate.ok) return gate.response
  const body: { name?: unknown; dateJoin?: unknown; username?: unknown; password?: unknown; archived?: unknown; expectedRevision?: unknown } | null = await request.json().catch(() => null)
  if (!body || (body.name !== undefined && typeof body.name !== 'string') || (body.dateJoin !== undefined && typeof body.dateJoin !== 'string') || typeof body.expectedRevision !== 'number' || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 1 || (body.username !== undefined && typeof body.username !== 'string') || (body.password !== undefined && typeof body.password !== 'string') || (body.archived !== undefined && typeof body.archived !== 'boolean')) return NextResponse.json({ error: 'Data profil tidak valid' }, { status: 400 })
  try { await updateFreelancer(await getDbOrThrow(), (await params).id, { expectedRevision: body.expectedRevision, name: typeof body.name === 'string' ? body.name : undefined, dateJoin: typeof body.dateJoin === 'string' ? body.dateJoin : undefined, username: typeof body.username === 'string' ? body.username : undefined, password: typeof body.password === 'string' ? body.password : undefined, archived: typeof body.archived === 'boolean' ? body.archived : undefined }); return NextResponse.json({ ok: true }) }
  catch { return NextResponse.json({ error: 'Profil tidak valid, ID sudah dipakai, atau versi berubah' }, { status: 409 }) }
}
