import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { confirmBufferRecovery, findBufferRecovery } from '@/lib/buffer-recovery'

export async function GET(_request: Request, { params }: { params: Promise<{ queueId: string }> }) {
  const gate = await requirePagePermission('/content', 'view')
  if (!gate.ok) return gate.response
  const { queueId } = await params
  try {
    return NextResponse.json(await findBufferRecovery(await getDbOrThrow(), queueId), { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Hasil Buffer belum dapat dicari — periksa koneksi dan tujuan percobaan' }, { status: 502, headers: { 'Cache-Control': 'no-store' } })
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ queueId: string }> }) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const gate = await requirePagePermission('/content', 'edit')
  if (!gate.ok) return gate.response
  const { queueId } = await params
  const body = await request.json().catch(() => null) as { attemptToken?: unknown; postId?: unknown } | null
  if (typeof body?.attemptToken !== 'string' || typeof body.postId !== 'string' || !body.attemptToken || !body.postId) return NextResponse.json({ error: 'Pilih hasil dan muat ulang percobaan sebelum konfirmasi' }, { status: 400 })
  try {
    return NextResponse.json(await confirmBufferRecovery(await getDbOrThrow(), { queueId, attemptToken: body.attemptToken, postId: body.postId }))
  } catch {
    return NextResponse.json({ error: 'Hasil tidak dapat dikaitkan — target tidak cocok atau percobaan sudah berubah' }, { status: 409 })
  }
}
