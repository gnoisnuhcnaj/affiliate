import { NextRequest, NextResponse } from 'next/server'
import { createSessionToken, SESSION_COOKIE, SESSION_TTL_MS, verifyPassword, warnAuthDisabled } from '@/lib/dashboard-auth'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  warnAuthDisabled()
  const body = (await request.json().catch(() => null)) as { password?: string } | null
  if (!body?.password) {
    return NextResponse.json({ error: 'Password wajib diisi' }, { status: 400 })
  }
  if (!verifyPassword(body.password)) {
    return NextResponse.json({ error: 'Password salah' }, { status: 401 })
  }

  const redirectTo = safeNext(new URL(request.url).searchParams.get('next'))
  const res = NextResponse.json({ ok: true, next: redirectTo })
  res.cookies.set(SESSION_COOKIE, createSessionToken(), {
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
