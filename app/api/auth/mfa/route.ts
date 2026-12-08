import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { CREATOR_PORTAL_COOKIE } from '@/lib/creator-portal-session'
import { finishMfaLogin } from '@/lib/auth/mfa'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { readAuthJson, safeLoginRedirect, sameOriginMutation } from '@/lib/auth/request-security'

export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const body = await readAuthJson(request)
  if (!body || typeof body !== 'object' || !('code' in body) || typeof body.code !== 'string') return NextResponse.json({ error: 'Kode autentikator wajib diisi' }, { status: 400 })
  try {
    const config = readAuthRuntimeConfig(process.env)
    if (config.provider !== 'supabase') return NextResponse.json({ error: 'Layanan autentikasi tidak tersedia' }, { status: 503 })
    const token = (await cookies()).get('dash_mfa')?.value ?? ''
    const session = await finishMfaLogin(await getDbOrThrow(), token, body.code, { ...config, realm: 'staff' }, createAuthProvider(config).mfaVerify)
    if (!session) return NextResponse.json({ error: 'Verifikasi gagal. Masuk ulang dan coba lagi.' }, { status: 401 })
    const response = NextResponse.json({ ok: true, next: safeLoginRedirect(new URL(request.url).searchParams.get('next')) })
    response.headers.set('Cache-Control', 'no-store')
    response.cookies.set(CREATOR_PORTAL_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 })
    response.cookies.set(SESSION_COOKIE, session.token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', expires: new Date(session.expiresAt) })
    response.cookies.set('dash_mfa', '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/auth', maxAge: 0 })
    return response
  } catch { return NextResponse.json({ error: 'Layanan autentikasi tidak tersedia' }, { status: 503 }) }
}
