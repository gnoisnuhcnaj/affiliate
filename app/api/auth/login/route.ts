import { NextRequest, NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { loginStaff } from '@/lib/auth/login-service'
import { readAuthJson, safeLoginRedirect, sameOriginMutation } from '@/lib/auth/request-security'
import { reserveLoginAttempt } from '@/lib/auth/rate-limit'
import { SESSION_COOKIE, warnAuthDisabled } from '@/lib/dashboard-auth'
import { normalizeUsername } from '@/lib/staff-auth'
import { AUTH_CONFIGURATION_ERROR, sessionSecret } from '@/lib/session-config'

export const dynamic = 'force-dynamic'

/** Generic failure delay: blunts online brute force on the public VPS. */
const FAILED_LOGIN_DELAY_MS = 300

export async function POST(request: NextRequest) {
  if (!sessionSecret()) return NextResponse.json({ error: AUTH_CONFIGURATION_ERROR }, { status: 503 })
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  warnAuthDisabled()
  const body = await readAuthJson(request) as { username?: string; password?: string } | null
  const username = typeof body?.username === 'string' ? normalizeUsername(body.username) : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!username || !password) {
    return NextResponse.json({ error: 'Username dan password wajib diisi' }, { status: 400 })
  }

  const db = await getDbOrThrow()
  if (!db) {
    return NextResponse.json({ error: 'Database tidak tersedia' }, { status: 500 })
  }

  if (username.length > 100 || password.length > 1024) return NextResponse.json({ error: 'Username atau password salah' }, { status: 400 })
  if (!await reserveLoginAttempt(db, 'staff', username)) return NextResponse.json({ error: 'Terlalu banyak percobaan; coba lagi nanti' }, { status: 429 })
  const result = await loginStaff(db, username, password)
  if (result.status === 'unavailable') return NextResponse.json({ error: 'Layanan autentikasi tidak tersedia' }, { status: 503 })
  if (result.status === 'mfa_required') {
    const response = NextResponse.json({ mfaRequired: true, enrollment: result.enrollment })
    response.headers.set('Cache-Control', 'no-store')
    response.cookies.set('dash_mfa', result.challengeToken, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/auth', maxAge: 300 })
    return response
  }
  if (result.status !== 'authenticated') {
    // One generic failure path — never reveals whether the username exists.
    await sleep(FAILED_LOGIN_DELAY_MS)
    return NextResponse.json({ error: 'Username atau password salah' }, { status: 401 })
  }

  const redirectTo = safeLoginRedirect(new URL(request.url).searchParams.get('next'))
  const res = NextResponse.json({ ok: true, next: redirectTo })
  res.cookies.set(SESSION_COOKIE, result.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    expires: new Date(result.expiresAt),
    path: '/',
  })
  return res
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
