import { describe, expect, it, vi } from 'vitest'
import { createPasswordAuthenticator, type AuthIdentityMapping } from '@/lib/auth/provider'
import { createSupabasePasswordVerifier } from '@/lib/auth/supabase-server'

const uuid = '00000000-0000-4000-8000-000000000001'
const mapping: AuthIdentityMapping = {
  realm: 'staff', username: 'operator', principalId: 'local-1', authUserId: uuid,
  email: 'operator@example.test', active: true, state: 'provisioned',
}
const config = { provider: 'supabase' as const, url: 'https://auth.example.test', publicKey: 'sb_publishable_test' }
const success = () => Response.json({
  user: { id: uuid, user_metadata: { role: 'admin' } },
  access_token: 'synthetic-private-access', refresh_token: 'synthetic-private-refresh',
})

describe('isolated password authenticator', () => {
  it('normalizes username and returns only the explicit realm-bound local identity', async () => {
    const resolve = vi.fn().mockResolvedValue(mapping)
    const verify = vi.fn().mockResolvedValue({ status: 'verified', authUserId: uuid })
    const authenticate = createPasswordAuthenticator({ resolve, verify })
    expect(await authenticate('staff', ' Operator ', 'password')).toEqual({
      status: 'authenticated', principal: { realm: 'staff', principalId: 'local-1', authUserId: uuid },
    })
    expect(resolve).toHaveBeenCalledWith('staff', 'operator')
    expect(verify).toHaveBeenCalledWith(mapping.email, 'password')
  })

  it.each([
    null, { ...mapping, active: false }, { ...mapping, state: 'pending' },
    { ...mapping, state: 'uncertain' }, { ...mapping, state: 'failed' },
    { ...mapping, realm: 'creator' }, { ...mapping, username: 'someone-else' },
    { ...mapping, authUserId: '' }, { ...mapping, email: '' }, { ...mapping, principalId: ' ' },
  ])('rejects unavailable or incompatible mappings without a password request: %j', async (value) => {
    const verify = vi.fn()
    const authenticate = createPasswordAuthenticator({ resolve: vi.fn().mockResolvedValue(value), verify })
    expect(await authenticate('staff', 'operator', 'password')).toEqual({ status: 'invalid_credentials' })
    expect(verify).not.toHaveBeenCalled()
  })

  it('does not resolve blank input or switch realms implicitly', async () => {
    const resolve = vi.fn().mockResolvedValue(mapping)
    const verify = vi.fn()
    const authenticate = createPasswordAuthenticator({ resolve, verify })
    expect(await authenticate('staff', '', 'password')).toEqual({ status: 'invalid_credentials' })
    expect(resolve).not.toHaveBeenCalled()
    expect(await authenticate('creator', 'operator', 'password')).toEqual({ status: 'invalid_credentials' })
    expect(verify).not.toHaveBeenCalled()
  })

  it.each(['invalid_credentials', 'unavailable'] as const)('propagates sanitized %s without fallback', async (status) => {
    const authenticate = createPasswordAuthenticator({
      resolve: vi.fn().mockResolvedValue(mapping), verify: vi.fn().mockResolvedValue({ status }),
    })
    expect(await authenticate('staff', 'operator', 'password')).toEqual({ status })
  })

  it('rejects a remote UUID mismatch and fails closed on dependency errors', async () => {
    const verify = vi.fn().mockResolvedValue({ status: 'verified', authUserId: 'other-user' })
    const resolve = vi.fn().mockResolvedValue(mapping)
    const authenticate = createPasswordAuthenticator({ resolve, verify })
    expect(await authenticate('staff', 'operator', 'password')).toEqual({ status: 'invalid_credentials' })
    resolve.mockRejectedValueOnce(new Error('private resolver information'))
    expect(await authenticate('staff', 'operator', 'password')).toEqual({ status: 'unavailable' })
    verify.mockRejectedValueOnce(new Error('private transport information'))
    expect(await authenticate('staff', 'operator', 'password')).toEqual({ status: 'unavailable' })
  })
})

describe('Supabase password transport (mock only)', () => {
  it('uses public-key password grant, no cache or redirects, and does not expose tokens or metadata', async () => {
    const transport = vi.fn().mockResolvedValue(success())
    const verify = createSupabasePasswordVerifier(config, transport)
    expect(transport).not.toHaveBeenCalled()
    expect(await verify(mapping.email, 'synthetic-password')).toEqual({ status: 'verified', authUserId: uuid })
    expect(transport).toHaveBeenCalledOnce()
    expect(transport).toHaveBeenCalledWith('https://auth.example.test/auth/v1/token?grant_type=password', expect.objectContaining({
      method: 'POST', redirect: 'error', cache: 'no-store',
      headers: { apikey: config.publicKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: mapping.email, password: 'synthetic-password' }),
      signal: expect.any(AbortSignal),
    }))
  })

  it.each(['invalid_credentials', 'email_not_confirmed', 'user_banned'])('handles %s without leaking remote errors', async (code) => {
    const verify = createSupabasePasswordVerifier(config, vi.fn().mockResolvedValue(Response.json({ error_code: code, msg: 'private details' }, { status: 400 })))
    expect(await verify(mapping.email, 'password')).toEqual({ status: 'invalid_credentials' })
  })

  it.each([301, 401, 403, 429, 500, 503])('treats unexpected HTTP %i as unavailable without retry', async (status) => {
    const transport = vi.fn().mockResolvedValue(new Response('private details', { status }))
    expect(await createSupabasePasswordVerifier(config, transport)(mapping.email, 'password')).toEqual({ status: 'unavailable' })
    expect(transport).toHaveBeenCalledOnce()
  })

  it.each([{}, { user: null }, { user: { id: 'not-a-uuid' } }])('rejects malformed success bodies: %j', async (body) => {
    expect(await createSupabasePasswordVerifier(config, vi.fn().mockResolvedValue(Response.json(body)))(mapping.email, 'password')).toEqual({ status: 'unavailable' })
  })

  it('sanitizes invalid JSON, network failures, and unknown error codes', async () => {
    for (const transport of [
      vi.fn().mockResolvedValue(new Response('not json')),
      vi.fn().mockRejectedValue(new Error('password private-access')),
      vi.fn().mockResolvedValue(Response.json({ error_code: 'unexpected_error' }, { status: 400 })),
    ]) expect(await createSupabasePasswordVerifier(config, transport)(mapping.email, 'password')).toEqual({ status: 'unavailable' })
  })

  it('bounds the entire response including body reads', async () => {
    vi.useFakeTimers()
    try {
      const transport = vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => new Promise<unknown>(() => {}) })
      const pending = createSupabasePasswordVerifier(config, transport)(mapping.email, 'password')
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await pending).toEqual({ status: 'unavailable' })
      expect(transport.mock.calls[0][1].signal.aborted).toBe(true)
    } finally { vi.useRealTimers() }
  })

  it('bounds a stalled fetch without retrying', async () => {
    vi.useFakeTimers()
    try {
      const transport = vi.fn().mockImplementation(() => new Promise<Response>(() => {}))
      const pending = createSupabasePasswordVerifier(config, transport)(mapping.email, 'password')
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await pending).toEqual({ status: 'unavailable' })
      expect(transport).toHaveBeenCalledOnce()
      expect(transport.mock.calls[0][1].signal.aborted).toBe(true)
    } finally { vi.useRealTimers() }
  })

  it('validates config before any request and refuses privileged keys', () => {
    expect(() => createSupabasePasswordVerifier({ ...config, publicKey: 'sb_secret_private' }, vi.fn())).toThrow()
    expect(() => createSupabasePasswordVerifier({ ...config, url: 'http://auth.example.test' }, vi.fn())).toThrow()
  })
})
