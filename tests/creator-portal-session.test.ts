import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSessionToken, parseSessionToken } from '@/lib/dashboard-auth'
import { createCreatorPortalToken, parseCreatorPortalToken } from '@/lib/creator-portal-session'
afterEach(() => vi.unstubAllEnvs())
describe('isolated freelancer sessions', () => {
  it('never accepts freelancer tokens as staff tokens or vice versa even with the same principal id', () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-secret')
    const freelancer = createCreatorPortalToken('same-id', 2)
    expect(parseSessionToken(freelancer)).toBeNull()
    expect(parseCreatorPortalToken(createSessionToken('same-id'))).toBeNull()
    expect(parseCreatorPortalToken(freelancer)).toMatchObject({ profileId: 'same-id', sessionVersion: 2 })
    expect(parseCreatorPortalToken(freelancer.replace('same-id', 'other'))).toBeNull()
  })
  it('fails closed without a secret and rejects expired sessions', () => {
    vi.stubEnv('SESSION_SECRET', ''); vi.stubEnv('DASHBOARD_PASSWORD', '')
    expect(() => createCreatorPortalToken('id', 1)).toThrow()
    expect(parseCreatorPortalToken('anything')).toBeNull()
    vi.stubEnv('SESSION_SECRET', 'synthetic-secret')
    expect(parseCreatorPortalToken(createCreatorPortalToken('id', 1, new Date(0)))).toBeNull()
  })
})
