import { NextResponse } from 'next/server'
import { checkFreelancerOrigin } from '@/lib/freelancer-auth'
import { FREELANCER_COOKIE } from '@/lib/freelancer-session'
import { cookies } from 'next/headers'
import { getDbOrThrow } from '@/db'
import { logoutProviderSession } from '@/lib/auth/runtime'
import { isOpaqueSessionToken } from '@/lib/auth/session-store'
export async function POST(request: Request) {
  const denied = checkFreelancerOrigin(request)
  if (denied) return denied
  const token = (await cookies()).get(FREELANCER_COOKIE)?.value
  if (isOpaqueSessionToken(token)) {
    try { await logoutProviderSession(await getDbOrThrow(), token, 'creator') }
    catch { return NextResponse.json({ error: 'Logout belum tersimpan; coba lagi' }, { status: 503 }) }
  }
  const response = NextResponse.json({ ok: true })
  response.cookies.set(FREELANCER_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 })
  return response
}
