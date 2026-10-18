import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth, requireRole } from '@/lib/api-auth-middleware'
import { listCreators } from '@/lib/api-creators'
export async function GET() {
  const denied = await requireAuth()
  if (denied) return denied
  return NextResponse.json({ creators: await listCreators(await getDbOrThrow()) }, { headers: { 'Cache-Control': 'no-store' } })
}
export async function POST(request: Request) {
  const auth = await requireRole('admin')
  if (!auth.ok) return auth.response
  void request
  return NextResponse.json({ error: 'Creator dikelola melalui Team' }, { status: 410 })
}
