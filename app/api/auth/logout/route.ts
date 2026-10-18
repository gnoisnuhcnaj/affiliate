import { NextResponse } from 'next/server'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { cookies } from 'next/headers'
import { getDbOrThrow } from '@/db'
import { logoutProviderSession } from '@/lib/auth/runtime'
import { isOpaqueSessionToken } from '@/lib/auth/session-store'
import { sameOriginMutation } from '@/lib/auth/request-security'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  if (isOpaqueSessionToken(token)) {
    try { await logoutProviderSession(await getDbOrThrow(), token, 'staff') }
    catch { return NextResponse.json({ error: 'Logout belum tersimpan; coba lagi' }, { status: 503 }) }
  }
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  return res
}
