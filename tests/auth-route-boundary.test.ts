import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { POST as staffLogin } from '@/app/api/auth/login/route'
import { POST as staffLogout } from '@/app/api/auth/logout/route'
import { POST as mfa } from '@/app/api/auth/mfa/route'
import { POST as ownerRecovery } from '@/app/api/setup/auth-reconcile/route'
import { POST as reconcile } from '@/app/api/team/auth/reconcile/route'

afterEach(() => vi.unstubAllEnvs())
const request = (path: string) => new NextRequest(`https://app.example.test${path}`, { method: 'POST', headers: { origin: 'https://evil.example.test' } })

describe('Auth route entry boundaries', () => {
  it('rejects cross-origin requests before any provider/DB access', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-test-secret')
    vi.stubEnv('AUTH_OWNER_BOOTSTRAP_TOKEN', 'synthetic-operator-token')
    for (const [handler, path] of [
      [staffLogin, '/api/auth/login'], [staffLogout, '/api/auth/logout'], [mfa, '/api/auth/mfa'],
      [ownerRecovery, '/api/setup/auth-reconcile'], [reconcile, '/api/team/auth/reconcile'],
    ] as const) expect((await handler(request(path))).status).toBe(403)
  })

  it('removes operator recovery entrypoints when their secret is absent', async () => {
    vi.stubEnv('AUTH_OWNER_BOOTSTRAP_TOKEN', '')
    expect((await ownerRecovery(request('/api/setup/auth-reconcile'))).status).toBe(404)
  })

  it('opens only exact invitation/recovery pages with private non-indexed response headers', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-test-secret')
    for (const path of ['/join', '/recover']) {
      const response = await proxy(new NextRequest(`https://app.example.test${path}`))
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toContain('no-store')
      expect(response.headers.get('referrer-policy')).toBe('no-referrer')
      expect(response.headers.get('x-robots-tag')).toContain('noindex')
    }
    for (const path of ['/join/private', '/recover/private']) {
      const response = await proxy(new NextRequest(`https://app.example.test${path}`))
      expect(response.status).toBe(307)
      expect(response.headers.get('location')).toContain('/login')
    }
  })

  it('treats opaque cookie as coarse proxy routing only, not a verified principal', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-test-secret')
    const response = await proxy(new NextRequest('https://app.example.test/api/contents', { headers: { cookie: `dash_session=sb1_${'a'.repeat(43)}` } }))
    expect(response.status).toBe(200)
    expect((await proxy(new NextRequest('https://app.example.test/api/contents', { headers: { cookie: 'dash_session=sb1_invalid' } }))).status).toBe(401)
  })
})
