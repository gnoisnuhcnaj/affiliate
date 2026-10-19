import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { createSessionToken, parseSessionToken } from '@/lib/dashboard-auth'
import { requireAuth, requireRole, resolveSessionMember } from '@/lib/api-auth-middleware'
import { requirePageAccess } from '@/lib/page-access'
import { POST as login } from '@/app/api/auth/login/route'

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }))

afterEach(() => vi.unstubAllEnvs())

function withoutSecret(mode: 'production' | 'development') {
  vi.stubEnv('NODE_ENV', mode)
  vi.stubEnv('SESSION_SECRET', '')
  vi.stubEnv('DASHBOARD_PASSWORD', '')
}

describe('production dashboard configuration', () => {
  it('fails closed at both proxy and route gates without a session secret', async () => {
    withoutSecret('production')
    expect((await proxy(new NextRequest('https://example.com/api/contents'))).status).toBe(503)
    expect((await requireAuth())?.status).toBe(503)
    const gate = await requireRole('admin')
    expect(gate.ok).toBe(false)
    if (!gate.ok) expect(gate.response.status).toBe(503)
    expect((await resolveSessionMember()).response?.status).toBe(503)
    await expect(requirePageAccess('/content')).rejects.toThrow(/SESSION_SECRET/)
    expect((await login(new NextRequest('https://example.com/api/auth/login', { method: 'POST' }))).status).toBe(503)
  })

  it('keeps token-gated bootstrap and agent routes accessible through the proxy', async () => {
    withoutSecret('production')
    expect((await proxy(new NextRequest('https://example.com/api/setup/bootstrap-admin'))).status).toBe(200)
    expect((await proxy(new NextRequest('https://example.com/api/agent/tasks'))).status).toBe(200)
  })

  it('exempts only the exact setup page, not arbitrary setup-prefixed pages', async () => {
    withoutSecret('production')
    vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
    expect((await proxy(new NextRequest('https://example.com/setup'))).status).toBe(200)
    expect((await proxy(new NextRequest('https://example.com/setup/private'))).status).toBe(307)
    expect((await proxy(new NextRequest('https://example.com/setup-other'))).status).toBe(307)
  })

  it('keeps local development open without signing an empty-secret session', async () => {
    withoutSecret('development')
    expect(await requireAuth()).toBeNull()
    expect((await requireRole('admin')).ok).toBe(true)
    expect(() => createSessionToken('member')).toThrow(/SESSION_SECRET/)
    expect(parseSessionToken('member.9999999999999.invalid')).toBeNull()
  })

  it('uses the nonempty legacy fallback consistently in node and proxy', async () => {
    withoutSecret('production')
    vi.stubEnv('DASHBOARD_PASSWORD', 'legacy-test-secret')
    const token = createSessionToken('member')
    expect(parseSessionToken(token)?.memberId).toBe('member')
    const request = new NextRequest('https://example.com/api/contents', {
      headers: { cookie: `dash_session=${token}` },
    })
    expect((await proxy(request)).status).toBe(200)
    expect((await proxy(new NextRequest('https://example.com/api/contents'))).status).toBe(401)
  })
})
