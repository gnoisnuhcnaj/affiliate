import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { checkCreatorPortalOrigin } from '@/lib/creator-portal-auth'
import { loginCreator } from '@/lib/auth/login-service'
import { CREATOR_PORTAL_COOKIE } from '@/lib/creator-portal-session'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { sessionSecret } from '@/lib/session-config'
import { reserveLoginAttempt } from '@/lib/auth/rate-limit'
import { readAuthJson } from '@/lib/auth/request-security'
import { normalizeLoginIdentifier } from '@/lib/auth/runtime'
export async function POST(request: Request) {
  const denied = checkCreatorPortalOrigin(request)
  if (denied) return denied
  if (!sessionSecret()) return NextResponse.json({ error: 'Login Creator Space belum dikonfigurasi' }, { status: 503 })
  const body = await readAuthJson(request) as { username?: unknown; password?: unknown } | null
  if (typeof body?.username !== 'string' || body.username.length > (body.username.includes('@') ? 320 : 100) || typeof body.password !== 'string' || body.password.length > 256) return NextResponse.json({ error: 'ID login atau password salah' }, { status: 400 })
  const identifier = normalizeLoginIdentifier(body.username)
  const db = await getDbOrThrow()
  if (!await reserveLoginAttempt(db, 'creator', identifier)) return NextResponse.json({ error: 'Terlalu banyak percobaan; coba lagi nanti' }, { status: 429 })
  const result = await loginCreator(db, identifier, body.password)
  if (result.status === 'unavailable') return NextResponse.json({ error: 'Layanan autentikasi tidak tersedia' }, { status: 503 })
  if (result.status !== 'authenticated') return NextResponse.json({ error: 'ID login atau password salah' }, { status: 401 })
  const response = NextResponse.json({ ok: true, next: '/creator-space' }, { headers: { 'Cache-Control': 'no-store' } })
  response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 })
  response.cookies.set(CREATOR_PORTAL_COOKIE, result.token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', expires: new Date(result.expiresAt) })
  return response
}
