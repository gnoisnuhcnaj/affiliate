import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { sessionSecret } from '@/lib/session-config'
import { markCreatorSpacePaid } from '@/lib/creator-space-payment'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePagePermission('/creator-space', 'manage')
  if (!gate.ok) return gate.response
  if (!sessionSecret()) return NextResponse.json({ error: 'Dev Mode tidak bisa mencatat pembayaran. Login sebagai staff admin/editor terdaftar.' }, { status: 403 })
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const body: { expectedRevision?: unknown } | null = await request.json().catch(() => null)
  if (!body || Object.keys(body).some((key) => key !== 'expectedRevision') || typeof body.expectedRevision !== 'number' || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 1) return NextResponse.json({ error: 'Versi kiriman tidak valid' }, { status: 400 })
  try { return NextResponse.json(await markCreatorSpacePaid(await getDbOrThrow(), (await params).id, body.expectedRevision, gate.member.id)) }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Pembayaran gagal dicatat' }, { status: 409 }) }
}
