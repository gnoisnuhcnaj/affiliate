import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { CREATOR_PORTAL_COOKIE } from '@/lib/creator-portal-session'
import { logoutProviderSession } from './runtime'
import { isOpaqueSessionToken } from './session-store'

/** A browser logout must not leave another realm signed in on the shared origin. */
export async function logoutBrowserSessions() {
  const jar = await cookies()
  const sessions = [
    { cookie: SESSION_COOKIE, realm: 'staff' },
    { cookie: CREATOR_PORTAL_COOKIE, realm: 'creator' },
  ] as const
  try {
    for (const { cookie, realm } of sessions) {
      const token = jar.get(cookie)?.value
      if (isOpaqueSessionToken(token)) await logoutProviderSession(await getDbOrThrow(), token, realm)
    }
  } catch {
    return NextResponse.json({ error: 'Logout belum tersimpan; coba lagi' }, { status: 503 })
  }
  const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  for (const { cookie } of sessions) {
    response.cookies.set(cookie, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 })
  }
  return response
}
