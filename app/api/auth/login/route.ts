import { NextRequest, NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { authenticateStaff } from '@/lib/api-team'
import { createSessionToken, SESSION_COOKIE, SESSION_TTL_MS, warnAuthDisabled } from '@/lib/dashboard-auth'
import { normalizeUsername } from '@/lib/staff-auth'
import { AUTH_CONFIGURATION_ERROR, sessionSecret } from '@/lib/session-config'

export const dynamic = 'force-dynamic'

/** Generic failure delay: blunts online brute force on the public VPS. */
const FAILED_LOGIN_DELAY_MS = 300

export async function POST(request: NextRequest) {
  if (!sessionSecret()) return NextResponse.json({ error: AUTH_CONFIGURATION_ERROR }, { status: 503 })
  warnAuthDisabled()
  const body = (await request.json().catch(() => null)) as { username?: string; password?: string } | null
  const username = typeof body?.username === 'string' ? normalizeUsername(body.username) : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!username || !password) {
    return NextResponse.json({ error: 'Username dan password wajib diisi' }, { status: 400 })
  }

  const db = await getDbOrThrow()
  if (!db) {
    return NextResponse.json({ error: 'Database tidak tersedia' }, { status: 500 })
  }

  const member = await authenticateStaff(db, username, password)
  if (!member) {
    // One generic failure path — never reveals whether the username exists.
    await sleep(FAILED_LOGIN_DELAY_MS)
    return NextResponse.json({ error: 'Username atau password salah' }, { status: 401 })
  }

  const redirectTo = safeNext(new URL(request.url).searchParams.get('next'))
  const res = NextResponse.json({ ok: true, next: redirectTo })
  res.cookies.set(SESSION_COOKIE, createSessionToken(member.id), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_TTL_MS / 1000,
    path: '/',
  })
  return res
}

/** Only allow relative redirect targets — never an open redirect. */
function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return '/'
  return next
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
