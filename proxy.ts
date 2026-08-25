import { NextRequest, NextResponse } from 'next/server'

/**
 * Dashboard lockdown (Next.js 16: the middleware convention is now `proxy`).
 * When DASHBOARD_PASSWORD is set:
 * - every page and /api/* request must carry a valid session cookie
 *   (issued by POST /api/auth/login), except the public exemptions below.
 * - /api/agent/* (and /api/mcp) are exempted HERE — they authenticate
 *   themselves with the AGENT_API_KEY bearer check inside their handlers.
 *
 * Without DASHBOARD_PASSWORD everything passes through (local dev mode);
 * the login page and lib/dashboard-auth warn loudly about it.
 */

const PUBLIC_PATHS = [
  '/login',
  '/api/auth', // login/logout themselves must be reachable pre-session
  '/api/agent', // bearer-authenticated by lib/api-auth, never cookie-gated
  '/api/mcp', // MCP endpoint: same AGENT_API_KEY bearer check in the route
  '/photos', // photo proxy: images are embedded by agents on Threads, must stay public
  '/videos', // video proxy (reels): same reason as /photos — public playback URLs
  '/docs', // agent API documentation page
]

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

export async function proxy(request: NextRequest) {
  const enabled = !!process.env.DASHBOARD_PASSWORD
  if (!enabled || isPublic(request.nextUrl.pathname)) return NextResponse.next()

  const token = request.cookies.get('dash_session')?.value
  if (!token || !(await isValidSession(token))) {
    // API requests get JSON; page navigations get redirected to /login.
    if (request.nextUrl.pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const loginUrl = new URL('/login', request.url)
    loginUrl.searchParams.set('next', request.nextUrl.pathname)
    return NextResponse.redirect(loginUrl)
  }
  return NextResponse.next()
}

/**
 * Verify "<expiresAtMs>.<hexHmac>" against HMAC-SHA256(DASHBOARD_PASSWORD).
 * Same scheme as lib/dashboard-auth (node:crypto on the server side); here we
 * re-implement it with WebCrypto so it also runs outside the Node runtime.
 */
async function isValidSession(token: string): Promise<boolean> {
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return false
  const payload = token.slice(0, dot)
  const macHex = token.slice(dot + 1)

  const expiresAt = Number(payload)
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false

  const password = process.env.DASHBOARD_PASSWORD ?? ''
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  const expectedHex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')

  // Length-mismatch short-circuit leaks only the digest length (fixed at 64).
  if (macHex.length !== expectedHex.length) return false
  let diff = 0
  for (let i = 0; i < expectedHex.length; i++) diff |= macHex.charCodeAt(i) ^ expectedHex.charCodeAt(i)
  return diff === 0
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|txt|xml)$).*)'],
}
