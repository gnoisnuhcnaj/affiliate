import { NextResponse } from 'next/server'
import { requirePagePermission } from '@/lib/api-auth-middleware'
export async function PATCH(_request: Request, _context: { params: Promise<{ id: string }> }) {
  void _request; void _context
  const auth = await requirePagePermission('/team', 'edit')
  if (!auth.ok) return auth.response
  return NextResponse.json({ error: 'Creator dikelola melalui Team' }, { status: 410 })
}
