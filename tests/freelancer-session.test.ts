import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSessionToken, parseSessionToken } from '@/lib/dashboard-auth'
import { createFreelancerToken, parseFreelancerToken } from '@/lib/freelancer-session'
afterEach(() => vi.unstubAllEnvs())
describe('isolated freelancer sessions', () => {
  it('never accepts freelancer tokens as staff tokens or vice versa even with the same principal id', () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-secret')
    const freelancer = createFreelancerToken('same-id', 2)
    expect(parseSessionToken(freelancer)).toBeNull()
    expect(parseFreelancerToken(createSessionToken('same-id'))).toBeNull()
    expect(parseFreelancerToken(freelancer)).toMatchObject({ profileId: 'same-id', sessionVersion: 2 })
    expect(parseFreelancerToken(freelancer.replace('same-id', 'other'))).toBeNull()
  })
  it('fails closed without a secret and rejects expired sessions', () => {
    vi.stubEnv('SESSION_SECRET', ''); vi.stubEnv('DASHBOARD_PASSWORD', '')
    expect(() => createFreelancerToken('id', 1)).toThrow()
    expect(parseFreelancerToken('anything')).toBeNull()
    vi.stubEnv('SESSION_SECRET', 'synthetic-secret')
    expect(parseFreelancerToken(createFreelancerToken('id', 1, new Date(0)))).toBeNull()
  })
})
