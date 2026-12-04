import { NextRequest, NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { loginStaff } from '@/lib/auth/login-service'
import { readAuthJson, safeLoginRedirect, sameOriginMutation } from '@/lib/auth/request-security'
import { reserveLoginAttempt } from '@/lib/auth/rate-limit'
import { SESSION_COOKIE, warnAuthDisabled } from '@/lib/dashboard-auth'
import { CREATOR_PORTAL_COOKIE } from '@/lib/creator-portal-session'
import { normalizeLoginIdentifier, resolveStaffToken } from '@/lib/auth/runtime'
import { firstAccessiblePage, hasPagePermission } from '@/lib/pages'
import { AUTH_CONFIGURATION_ERROR, sessionSecret } from '@/lib/session-config'

export const dynamic = 'force-dynamic'

/** Generic failure delay: blunts online brute force on the public VPS. */
const FAILED_LOGIN_DELAY_MS = 300

export async function POST(request: NextRequest) {
  if (!sessionSecret()) return NextResponse.json({ error: AUTH_CONFIGURATION_ERROR }, { status: 503 })
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  warnAuthDisabled()
  const body = await readAuthJson(request) as { username?: string; password?: string } | null
  const identifier = typeof body?.username === 'string' ? normalizeLoginIdentifier(body.username) : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!identifier || !password) {
    return NextResponse.json({ error: 'Username atau email dan password wajib diisi' }, { status: 400 })
  }

  const db = await getDbOrThrow()
  if (!db) {
    return NextResponse.json({ error: 'Database tidak tersedia' }, { status: 500 })
  }

  if (identifier.length > (identifier.includes('@') ? 320 : 100) || password.length > 1024) return NextResponse.json({ error: 'Username atau password salah' }, { status: 400 })
  if (!await reserveLoginAttempt(db, 'staff', identifier)) return NextResponse.json({ error: 'Terlalu banyak percobaan; coba lagi nanti' }, { status: 429 })
  const result = await loginStaff(db, identifier, password)
  if (result.status === 'unavailable') return NextResponse.json({ error: 'Layanan autentikasi tidak tersedia' }, { status: 503 })
  if (result.status !== 'authenticated') {
    // One generic failure path — never reveals whether the username exists.
    await sleep(FAILED_LOGIN_DELAY_MS)
    return NextResponse.json({ error: 'Username atau password salah' }, { status: 401 })
  }

  const member = await resolveStaffToken(db, result.token)
  if (!member) return NextResponse.json({ error: 'Sesi tidak dapat diverifikasi' }, { status: 503 })
  const requested = safeLoginRedirect(new URL(request.url).searchParams.get('next'))
  const pathname = new URL(requested, request.url).pathname
  // These consent pages share the Accounts permission; they are not sidebar permission keys.
  const page = pathname === '/agent-access' || pathname === '/agent-access/native' ? '/accounts' : pathname === '/' ? '/' : pathname.startsWith('/creator-space') ? '/creator-space' : `/${pathname.split('/')[1]}`
  const redirectTo = hasPagePermission(member, page, 'view') ? requested : firstAccessiblePage(member) ?? '/access-denied'
  const res = NextResponse.json({ ok: true, next: redirectTo }, { headers: { 'Cache-Control': 'no-store' } })
  res.cookies.set(CREATOR_PORTAL_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 })
  res.cookies.set('dash_mfa', '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/auth', maxAge: 0 })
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
