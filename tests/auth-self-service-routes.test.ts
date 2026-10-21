import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST as exchange } from '@/app/api/auth/invitations/exchange/route'
import { POST as claim } from '@/app/api/auth/invitations/claim/route'
import { GET as status } from '@/app/api/auth/invitations/status/route'
import { POST as recoveryStart } from '@/app/api/auth/recovery/start/route'
import { POST as recoveryVerify } from '@/app/api/auth/recovery/verify/route'
import { POST as recoveryComplete } from '@/app/api/auth/recovery/complete/route'

const mocks = vi.hoisted(() => ({ db: vi.fn(), cookie: vi.fn(), config: vi.fn(), provider: vi.fn(), exchange: vi.fn(), readClaim: vi.fn(), status: vi.fn(), claim: vi.fn(), resend: vi.fn(), verify: vi.fn(), start: vi.fn(), verifyRecovery: vi.fn(), complete: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: mocks.cookie }) }))
vi.mock('@/lib/auth/self-service', () => ({ requireSelfServiceConfig: mocks.config, requireInvitationConfig: mocks.config }))
vi.mock('@/lib/auth/supabase-client', () => ({ createAuthProvider: mocks.provider }))
vi.mock('@/lib/auth/invitation-store', () => ({ INVITATION_CLAIM_COOKIE: 'affiliate_invite_claim', RECOVERY_COOKIE: 'affiliate_recovery',
  isCapability: (token: string, prefix: string) => new RegExp(`^${prefix}_[A-Za-z0-9_-]{43}$`).test(token),
  exchangeInvitationToken: mocks.exchange, readInvitationClaim: mocks.readClaim }))
vi.mock('@/lib/auth/invitations', () => ({ claimInvitation: mocks.claim, invitationStatus: mocks.status }))
vi.mock('@/lib/auth/recovery', () => ({ startRecovery: mocks.start, verifyRecoveryCode: mocks.verifyRecovery, completeRecovery: mocks.complete }))

const config = { provider: 'supabase', issuer: 'https://auth.example.test/auth/v1', organizationId: 'org', applicationId: 'app', appOrigin: 'https://app.example.test' }
const token = `ic1_${'a'.repeat(43)}`
const invite = { id: 'invitation', issuer: config.issuer, organizationId: 'org', applicationId: 'app', realm: 'staff' }
function request(body: unknown, origin = config.appOrigin) {
  return new Request(`${config.appOrigin}/api/auth/test`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('AUTH_APP_ORIGIN', config.appOrigin)
  vi.stubEnv('NODE_ENV', 'production')
  mocks.config.mockReturnValue(config)
  mocks.db.mockResolvedValue({})
  mocks.cookie.mockReturnValue({ value: token })
  mocks.readClaim.mockResolvedValue({ invitation: invite })
  mocks.provider.mockReturnValue({ provisionInvited: vi.fn(), inspectProvisionedUser: vi.fn() })
})
afterEach(() => vi.unstubAllEnvs())

describe('self-service HTTP boundaries without provider network', () => {
  it('rejects cross-origin requests before any database or provider work', async () => {
    for (const handler of [exchange, claim, recoveryStart, recoveryVerify, recoveryComplete]) {
      expect((await handler(request({}, 'https://foreign.example.test'))).status).toBe(403)
    }
    expect(mocks.db).not.toHaveBeenCalled()
    expect(mocks.provider).not.toHaveBeenCalled()
  })

  it('returns only a private HttpOnly capability cookie from link exchange', async () => {
    const link = `in1_${'b'.repeat(43)}`
    mocks.exchange.mockResolvedValue({ token, expiresAt: new Date(Date.now() + 60_000).toISOString(), invitation: invite })
    const response = await exchange(request({ token: link }))
    expect(response.status).toBe(200)
    expect(await response.json()).not.toHaveProperty('token')
    const cookie = response.headers.get('set-cookie') ?? ''
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('SameSite=strict')
    expect(cookie).toContain('Path=/api/auth')
    expect(cookie).not.toContain('Domain=')
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
  })

  it('requires recipient names and refuses caller-supplied privilege fields', async () => {
    const valid = { firstName: 'Budi', lastName: 'Santoso', email: 'budi@example.test', password: 'synthetic-password' }
    expect((await claim(request({ ...valid, lastName: '' }))).status).toBe(400)
    expect((await claim(request({ ...valid, role: 'admin' }))).status).toBe(400)
    expect(mocks.claim).not.toHaveBeenCalled()
  })

  it('completes directly without sending mail or issuing a login session', async () => {
    mocks.claim.mockResolvedValue({ state: 'completed', username: 'budisantoso', identityId: 'identity', operationId: 'operation' })
    const response = await claim(request({ firstName: 'Budi', lastName: 'Santoso', email: 'budi@example.test', password: 'synthetic-password' }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ state: 'completed', username: 'budisantoso', realm: 'staff' })
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(mocks.claim).toHaveBeenCalledOnce()
    expect(mocks.resend).not.toHaveBeenCalled()
  })

  it('denies a continuation belonging to another application before claiming', async () => {
    mocks.readClaim.mockResolvedValue({ invitation: { ...invite, applicationId: 'other' } })
    const response = await claim(request({ firstName: 'Budi', lastName: 'Santoso', email: 'budi@example.test', password: 'synthetic-password' }))
    expect(response.status).toBe(400)
    expect(mocks.claim).not.toHaveBeenCalled()
  })

  it('exposes only coarse cookie-bound status and maps internal lifecycle names', async () => {
    mocks.status.mockResolvedValue({ state: 'claimed', realm: 'staff', username: 'budisantoso', expiresAt: '2026-10-22T00:00:00.000Z', email: 'hidden@example.test' })
    const response = await status()
    expect(await response.json()).toEqual({ state: 'uncertain', realm: 'staff', username: 'budisantoso', expiresAt: '2026-10-22T00:00:00.000Z' })
  })

  it('does not reveal delivery outcome or account existence in recovery start', async () => {
    mocks.start.mockRejectedValue(new Error('synthetic-no-match'))
    const response = await recoveryStart(request({ username: 'unknown@example.test', realm: 'staff' }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ state: 'sent' })
  })

  it('fails closed before database access when self-service configuration is unavailable', async () => {
    mocks.config.mockImplementation(() => { throw new Error('synthetic-disabled') })
    const response = await exchange(request({ token: `in1_${'b'.repeat(43)}` }))
    expect(response.status).toBe(503)
    expect(mocks.db).not.toHaveBeenCalled()
    expect(mocks.exchange).not.toHaveBeenCalled()
  })
})
