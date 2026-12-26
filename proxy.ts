import { NextRequest, NextResponse } from 'next/server'
import { AUTH_CONFIGURATION_ERROR, dashboardAuthMisconfigured, sessionSecret } from '@/lib/session-config'

/**
 * Dashboard lockdown (Next.js 16: the middleware convention is now `proxy`).
 * When SESSION_SECRET (or the legacy DASHBOARD_PASSWORD fallback) is set:
 * - every page and /api/* request must carry a valid session cookie
 *   (issued by POST /api/auth/login), except the public exemptions below.
 * - /api/agent/* (and /api/mcp) are exempted HERE — they authenticate
 *   themselves with the AGENT_API_KEY bearer check inside their handlers.
 * - Authorization (role) is checked in-route via requireRole; this proxy only
 *   authenticates the session cookie and never touches the DB.
 *
 * Without a secret, only local development passes through. Production refuses
 * dashboard requests; public routes retain their own bearer/bootstrap gates.
 */

const PUBLIC_PATHS = [
  '/login',
  '/api/auth', // login/logout/invitation/recovery endpoints apply their own gates
  '/api/agent', // bearer-authenticated by lib/api-auth, never cookie-gated
  '/api/mcp', // MCP endpoint: same AGENT_API_KEY bearer check in the route
  // One-time bootstrap for the first admin. It cannot use a session cookie —
  // no session can exist before the first member does. It carries its own
  // lock instead: BOOTSTRAP_ADMIN_TOKEN, and it refuses once any member exists.
  '/api/setup',
  '/photos', // photo proxy: images are embedded by agents on Threads, must stay public
  '/videos', // video proxy (reels): same reason as /photos — public playback URLs
  '/docs', // agent API documentation page
]

function isPublic(pathname: string): boolean {
  // Invitation pages are exact public entrypoints, not a broad prefix exemption.
  if (pathname === '/join' || pathname === '/recover') return true
  if (pathname === '/api/version') return true // Opaque deployment ID check (same value Next.js emits on <html data-dpl-id>) for client skew recovery.
  if (pathname.startsWith('/.well-known/')) return true // Well-known OAuth/OIDC discovery probes must return metadata or clean 404, never redirect to /login.
  if (['/api/internal-inventory/bridge', '/api/internal-mobile-upload/media', '/api/internal-mobile-upload/jobs', '/api/internal-connector-update', '/api/internal-native', '/api/agent-mcp', '/api/agent-mcp/native', '/api/agent-mcp/native/authorize', '/api/agent-mcp/native/token', '/api/agent-mcp/native/revoke', '/api/agent-mcp/native/register', '/api/agent-auth/authorize', '/api/agent-auth/token', '/api/agent-auth/revoke'].includes(pathname)) return true // Independently release-gated OAuth surfaces, not dashboard-cookie routes. Exact paths only: the native browser consent routes under /api/agent-mcp/native/auth stay cookie-gated here and re-verify the session themselves.
  if (pathname === '/setup') return true // Exact first-owner page; API has its own operator gate.
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

export async function proxy(request: NextRequest) {
  // Portal handlers have a distinct cookie/token namespace and fresh owner gate.
  const path = request.nextUrl.pathname
  if (['auth', 'brands', 'events', 'submissions'].some(segment => path === `/api/creator-space/${segment}` || path.startsWith(`/api/creator-space/${segment}/`))) return NextResponse.next()
  if (path === '/creator-space' || path.startsWith('/creator-space/') || path === '/freelance' || path.startsWith('/freelance/') || path === '/api/freelance' || path.startsWith('/api/freelance/')) return NextResponse.next()
  if (path === '/join' || path === '/recover') {
    const response = NextResponse.next()
    response.headers.set('Cache-Control', 'no-store, max-age=0')
    response.headers.set('Referrer-Policy', 'no-referrer')
    response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive')
    return response
  }
  if (isPublic(path)) return NextResponse.next()
  if (dashboardAuthMisconfigured()) {
    return NextResponse.json({ error: AUTH_CONFIGURATION_ERROR }, { status: 503 })
  }
  if (!sessionSecret()) return NextResponse.next()

  const token = request.cookies.get('dash_session')?.value
  // Opaque cookies are only a routing hint here. Every protected handler/layout
  // performs the authoritative DB session + fresh principal/grant check.
  const opaque = Boolean(token && /^sb1_[A-Za-z0-9_-]{43}$/.test(token))
  if (!token || (!opaque && !(await isValidSession(token)))) {
    // API requests get JSON; page navigations get redirected to /login.
    if (request.nextUrl.pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const loginUrl = new URL('/login', request.url)
    // The query is part of the page: connecting a PC carries its request there.
    loginUrl.searchParams.set('next', `${request.nextUrl.pathname}${request.nextUrl.search}`)
    return NextResponse.redirect(loginUrl)
  }
  return NextResponse.next()
}

/**
 * Verify "<memberId>.<expiresAtMs>.<hexHmac>" against HMAC-SHA256(secret) over
 * "<memberId>.<expiresAtMs>". Same scheme as lib/dashboard-auth (node:crypto
 * on the server side); here we re-implement it with WebCrypto so it also runs
 * outside the Node runtime. Keep both implementations in sync.
 */
async function isValidSession(token: string): Promise<boolean> {
  const parts = token.split('.')
  if (parts.length !== 3) return false
  const [memberId, expiresAtStr, macHex] = parts
  if (!memberId || !/^\d+$/.test(expiresAtStr)) return false

  const expiresAt = Number(expiresAtStr)
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false

  const secret = sessionSecret()
  if (!secret) return false
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const payload = `${memberId}.${expiresAt}`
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
