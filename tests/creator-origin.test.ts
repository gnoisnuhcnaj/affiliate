import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkFreelancerOrigin } from '@/lib/freelancer-auth'

afterEach(() => vi.unstubAllEnvs())

describe('Creator browser origin behind a reverse proxy', () => {
  it('accepts the configured public origin rather than the internal container address', async () => {
    vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
    const request = new Request('http://0.0.0.0:3000/api/freelance/auth/login', { method: 'POST', headers: { origin: 'https://affiliate.example.test' } })
    const denied = checkFreelancerOrigin(request)
    expect(denied ? await denied.json() : null).toBeNull()
  })

  it('rejects foreign, missing, null and spoofed-forwarded origins', () => {
    vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
    for (const origin of [undefined, 'null', 'https://evil.example.test', 'http://0.0.0.0:3000']) {
      const headers: Record<string, string> = { 'x-forwarded-host': 'affiliate.example.test', 'x-forwarded-proto': 'https' }
      if (origin) headers.origin = origin
      expect(checkFreelancerOrigin(new Request('http://0.0.0.0:3000/api/freelance/auth/login', { headers }))?.status).toBe(403)
    }
  })
})
