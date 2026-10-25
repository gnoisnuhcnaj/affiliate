import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/creator-space/auth/login/route'
import { CREATOR_PORTAL_COOKIE } from '@/lib/creator-portal-session'
import { PERSISTENT_SESSION_TTL_MS } from '@/lib/auth/session-policy'

const mocks = vi.hoisted(() => ({ login: vi.fn(), limit: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: async () => ({}) }))
vi.mock('@/lib/auth/login-service', () => ({ loginCreator: mocks.login }))
vi.mock('@/lib/auth/rate-limit', () => ({ reserveLoginAttempt: mocks.limit }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
  vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
  vi.stubEnv('NODE_ENV', 'production')
  mocks.limit.mockResolvedValue(true)
})
afterEach(() => vi.unstubAllEnvs())

function request() {
  return new Request('https://affiliate.example.test/api/creator-space/auth/login', {
    method: 'POST', headers: { origin: 'https://affiliate.example.test', 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'creator', password: 'synthetic-password' }),
  })
}

describe('Creator login persistent cookie', () => {
  it('preserves the absolute session expiry and browser persistence attributes', async () => {
    const expires = new Date(Math.floor((Date.now() + PERSISTENT_SESSION_TTL_MS) / 1000) * 1000)
    mocks.login.mockResolvedValue({ status: 'authenticated', token: 'synthetic-token', expiresAt: expires.toISOString() })
    const response = await POST(request())
    expect(response.status).toBe(200)
    const cookie = response.cookies.get(CREATOR_PORTAL_COOKIE)
    expect(cookie?.expires).toEqual(expires)
    expect(cookie?.httpOnly).toBe(true)
    expect(cookie?.secure).toBe(true)
    expect(cookie?.sameSite).toBe('lax')
    expect(cookie?.path).toBe('/')
    expect(response.headers.get('set-cookie')).toContain(`Expires=${expires.toUTCString()}`)
    expect(await response.json()).toEqual({ ok: true, next: '/creator-space' })
  })

  it('never issues a cookie when authentication fails', async () => {
    mocks.login.mockResolvedValue({ status: 'invalid_credentials' })
    const response = await POST(request())
    expect(response.status).toBe(401)
    expect(response.cookies.get(CREATOR_PORTAL_COOKIE)).toBeUndefined()
  })
})
