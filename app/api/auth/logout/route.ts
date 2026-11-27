import { NextResponse } from 'next/server'
import { logoutBrowserSessions } from '@/lib/auth/browser-logout'
import { sameOriginMutation } from '@/lib/auth/request-security'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  return logoutBrowserSessions()
}
