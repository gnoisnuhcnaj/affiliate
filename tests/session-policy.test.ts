import { afterEach, describe, expect, it, vi } from 'vitest'
import { PERSISTENT_SESSION_DAYS, PERSISTENT_SESSION_TTL_MS } from '@/lib/auth/session-policy'
import { SESSION_TTL_MS, createSessionToken, parseSessionToken } from '@/lib/dashboard-auth'
import { CREATOR_PORTAL_TTL_MS, createCreatorPortalToken, parseCreatorPortalToken } from '@/lib/creator-portal-session'
import { OPAQUE_SESSION_TTL_MS } from '@/lib/auth/session-store'
afterEach(() => vi.unstubAllEnvs())
describe('persistent browser session lifetime', () => {
  it('aligns native, legacy Staff and Creator issuance to absolute ninety days', () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-test-session-secret')
    expect(PERSISTENT_SESSION_DAYS).toBe(90)
    expect(PERSISTENT_SESSION_TTL_MS).toBe(90 * 24 * 60 * 60 * 1000)
    expect([SESSION_TTL_MS, CREATOR_PORTAL_TTL_MS, OPAQUE_SESSION_TTL_MS]).toEqual(Array(3).fill(PERSISTENT_SESSION_TTL_MS))
    const now = new Date()
    expect(parseSessionToken(createSessionToken('staff', now))?.expiresAt).toBe(now.getTime() + PERSISTENT_SESSION_TTL_MS)
    expect(parseCreatorPortalToken(createCreatorPortalToken('creator', 1, now))?.expiresAt).toBe(now.getTime() + PERSISTENT_SESSION_TTL_MS)
  })
})
