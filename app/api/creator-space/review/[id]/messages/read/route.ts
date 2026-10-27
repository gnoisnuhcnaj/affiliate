import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sessionSecret } from '@/lib/session-config'
import { discussionReadPost } from '@/lib/discussion-read-route'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePagePermission('/creator-space', 'view'); if (!gate.ok) return gate.response
  if (!sessionSecret()) return NextResponse.json({ error: 'Login staff terdaftar diperlukan' }, { status: 403 })
  return discussionReadPost(request, await getDbOrThrow(), (await params).id, { kind: 'staff', id: gate.member.id })
}
