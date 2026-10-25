import { NextResponse } from 'next/server'
import { sessionSecret } from '@/lib/session-config'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { discussionGet, discussionPost } from '@/lib/creator-space-discussion-route'
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRole('editor'); if (!gate.ok) return gate.response
  return discussionGet(request, await getDbOrThrow(), (await params).id, undefined, { kind: 'staff', id: gate.member.id })
}
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRole('editor'); if (!gate.ok) return gate.response
  if (!sessionSecret()) return NextResponse.json({ error: 'Dev Mode tidak bisa mengirim chat. Aktifkan SESSION_SECRET, lalu login sebagai staff admin/editor terdaftar.' }, { status: 403 })
  return discussionPost(request, await getDbOrThrow(), (await params).id, { kind: 'staff', id: gate.member.id, name: gate.member.name })
}
