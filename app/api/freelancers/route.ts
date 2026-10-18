import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { createFreelancer, listFreelancers } from '@/lib/api-freelancers'
export async function GET() {
  const gate = await requireRole('admin'); if (!gate.ok) return gate.response
  return NextResponse.json({ freelancers: await listFreelancers(await getDbOrThrow()) }, { headers: { 'Cache-Control': 'no-store' } })
}
export async function POST(request: Request) {
  const gate = await requireRole('admin'); if (!gate.ok) return gate.response
  const body: { name?: unknown; dateJoin?: unknown; creatorId?: unknown; username?: unknown; password?: unknown } | null = await request.json().catch(() => null)
  if (body?.creatorId !== undefined || typeof body?.name !== 'string' || typeof body.dateJoin !== 'string' || typeof body.username !== 'string' || typeof body.password !== 'string') return NextResponse.json({ error: 'Isi nama, tanggal bergabung dan ID/password' }, { status: 400 })
  try { return NextResponse.json(await createFreelancer(await getDbOrThrow(), { name: body.name, dateJoin: body.dateJoin, username: body.username, password: body.password }), { status: 201 }) }
  catch { return NextResponse.json({ error: 'Data tidak valid atau Creator/ID sudah dipakai' }, { status: 400 }) }
}
