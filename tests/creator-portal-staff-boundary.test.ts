import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { createCreatorPortalToken } from '@/lib/creator-portal-session'
import { requireAuth } from '@/lib/api-auth-middleware'
const state = vi.hoisted(() => ({ token: '' }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (name: string) => name === 'dash_session' ? { value: state.token } : undefined }) }))
afterEach(() => vi.unstubAllEnvs())
describe('freelancer credentials never authorize staff resources', () => {
  it('rejects a copied freelancer token in staff cookies and every representative staff proxy path', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-secret')
    state.token = createCreatorPortalToken('same-id', 1)
    for (const path of ['/api/contents', '/api/accounts', '/api/team', '/api/freelance-review']) {
      const request = new NextRequest(`https://example.com${path}`, { headers: { cookie: `dash_session=${state.token}; freelance_session=${state.token}` } })
      expect((await proxy(request)).status).toBe(401)
    }
    expect((await requireAuth())?.status).toBe(401)
    expect((await proxy(new NextRequest('https://example.com/content', { headers: { cookie: `freelance_session=${state.token}` } }))).headers.get('location')).toContain('/login')
  })
})
