import 'server-only'
import { NextResponse } from 'next/server'

export const SELF_SERVICE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
}

export function selfServiceJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: SELF_SERVICE_HEADERS })
}

export function setSelfServiceCookie(response: NextResponse, name: string, value: string, expiresAt: string) {
  response.cookies.set(name, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/auth',
    expires: new Date(expiresAt),
  })
}
