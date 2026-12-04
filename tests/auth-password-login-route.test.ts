import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/auth/login/route'

const mocks = vi.hoisted(() => ({ db: vi.fn(), login: vi.fn(), limit: vi.fn(), resolve: vi.fn() }))
vi.mock('@/lib/auth/runtime', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth/runtime')>('@/lib/auth/runtime')
  return { ...actual, resolveStaffToken: mocks.resolve }
})
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/auth/login-service', () => ({ loginStaff: mocks.login }))
vi.mock('@/lib/auth/rate-limit', () => ({ reserveLoginAttempt: mocks.limit }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
  vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
  vi.stubEnv('NODE_ENV', 'production')
  mocks.db.mockResolvedValue({})
  mocks.limit.mockResolvedValue(true)
  mocks.resolve.mockResolvedValue({ id: 'staff', role: 'admin', allowedPages: null, pagePermissions: { '/content': 'view' }, accountLevel: 'user' })
})
afterEach(() => vi.unstubAllEnvs())

function request(next = '/content') {
  return new NextRequest(`http://internal:3000/api/auth/login?next=${encodeURIComponent(next)}`, { method: 'POST',
    headers: { origin: 'https://affiliate.example.test', 'content-type': 'application/json' },
    body: JSON.stringify({ username: ' Admin ', password: 'synthetic-password' }) })
}

describe('password-only staff login response', () => {
  it('sets the app session directly and clears a stale MFA challenge cookie', async () => {
    const token = `sb1_${'a'.repeat(43)}`
    mocks.login.mockResolvedValue({ status: 'authenticated', token, expiresAt: new Date(Date.now() + 3600_000).toISOString() })
    const response = await POST(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, next: '/content' })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.cookies.get('dash_session')?.value).toBe(token)
    expect(response.cookies.get('dash_mfa')?.value).toBe('')
    const cookie = response.headers.get('set-cookie') ?? ''
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('SameSite=lax')
    expect(cookie).not.toContain('Domain=')
    expect(mocks.login).toHaveBeenCalledWith({}, 'admin', 'synthetic-password')
  })

  it('uses the first visible page instead of a hidden requested page', async () => {
    mocks.login.mockResolvedValue({ status: 'authenticated', token: 'synthetic-session-token', expiresAt: new Date(Date.now() + 3600_000).toISOString() })
    mocks.resolve.mockResolvedValue({ id: 'staff', role: 'admin', allowedPages: null, accountLevel: 'user', pagePermissions: { '/brand-product': 'view' } })
    const response = await POST(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, next: '/brand-product' })
  })

  it('returns to agent consent only when Accounts is visible', async () => {
    mocks.login.mockResolvedValue({ status: 'authenticated', token: `sb1_${'a'.repeat(43)}`, expiresAt: new Date(Date.now() + 3600_000).toISOString() })
    const member = { id: 'staff', role: 'admin', allowedPages: null, accountLevel: 'user' }
    mocks.resolve.mockResolvedValue({ ...member, pagePermissions: { '/accounts': 'view' } })
    expect(await (await POST(request('/agent-access'))).json()).toEqual({ ok: true, next: '/agent-access' })
    expect(await (await POST(request('/agent-access/native'))).json()).toEqual({ ok: true, next: '/agent-access/native' })
    mocks.resolve.mockResolvedValue({ ...member, pagePermissions: { '/content': 'view' } })
    expect(await (await POST(request('/agent-access'))).json()).toEqual({ ok: true, next: '/content' })
  })

  it('preserves rate-limit rejection without issuing a session or checking password', async () => {
    mocks.limit.mockResolvedValue(false)
    const response = await POST(request())
    expect(response.status).toBe(429)
    expect(response.cookies.get('dash_session')).toBeUndefined()
    expect(mocks.login).not.toHaveBeenCalled()
  })

  it('does not issue a session when the password provider is unavailable', async () => {
    mocks.login.mockResolvedValue({ status: 'unavailable' })
    const response = await POST(request())
    expect(response.status).toBe(503)
    expect(response.cookies.get('dash_session')).toBeUndefined()
    expect(await response.json()).toEqual({ error: 'Layanan autentikasi tidak tersedia' })
  })
})
