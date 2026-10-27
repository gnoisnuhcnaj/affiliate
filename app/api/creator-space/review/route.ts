import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { hasPagePermission } from '@/lib/pages'
import { listSubmissions } from '@/lib/creator-space-submissions'
export async function GET(request: Request) {
  const gate = await requirePagePermission('/creator-space', 'view'); if (!gate.ok) return gate.response
  const offset = Number(new URL(request.url).searchParams.get('offset') ?? 0)
  if (!Number.isSafeInteger(offset) || offset < 0) return NextResponse.json({ error: 'Pagination tidak valid' }, { status: 400 })
  return NextResponse.json({ submissions: await listSubmissions(await getDbOrThrow(), { offset, viewer: { kind: 'staff', id: gate.member.id } }), canRegister: hasPagePermission(gate.member, '/content', 'edit') && hasPagePermission(gate.member, '/creator-space', 'edit') }, { headers: { 'Cache-Control': 'no-store' } })
}
