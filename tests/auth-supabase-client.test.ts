import { describe, expect, it, vi } from 'vitest'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import type { SupabaseRuntimeConfig } from '@/lib/auth/runtime-config'

const config: SupabaseRuntimeConfig = { provider: 'supabase', url: 'https://auth.example.test', issuer: 'https://auth.example.test/auth/v1',
  publicKey: 'sb_publishable_test', adminKey: 'sb_secret_test', appOrigin: 'https://affiliate.example.test', organizationId: 'org', applicationId: 'affiliate' }
const subject = '00000000-0000-4000-8000-000000000001'
function response() {
  const claims = Buffer.from(JSON.stringify({ iss: config.issuer, sub: subject, aud: 'authenticated', aal: 'aal1', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')
  return Response.json({ access_token: `synthetic.${claims}.synthetic`, refresh_token: 'synthetic-refresh', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer',
    user: { id: subject, aud: 'authenticated', email: 'staff@example.test', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } })
}

describe('official SDK server-only provider transport', () => {
  it('uses ordinary public-key password validation and preserves server-only credentials', async () => {
    const transport = vi.fn().mockResolvedValue(response())
    const provider = createAuthProvider(config, transport)
    const tokens = await provider.password('staff@example.test', 'synthetic-password')
    expect(tokens.subject).toBe(subject)
    expect(tokens.refreshToken).toBe('synthetic-refresh')
    expect(transport).toHaveBeenCalledOnce()
    const [url, options] = transport.mock.calls[0]
    expect(url).toBe('https://auth.example.test/auth/v1/token?grant_type=password')
    expect(options.headers.apikey).toBe(config.publicKey)
    expect(options.redirect).toBe('error')
    expect(options.cache).toBe('no-store')
    expect(options.body).toContain('staff@example.test')
  })

  it.each([
    { iss: 'https://other.example.test/auth/v1' }, { aud: 'service_role' }, { sub: 'other-user' }, { aal: 'unknown' }, { exp: 1 },
  ])('rejects incorrect provider token bindings: %j', async (change) => {
    const body = await response().json()
    const claims = JSON.parse(Buffer.from(body.access_token.split('.')[1], 'base64url').toString('utf8'))
    body.access_token = `synthetic.${Buffer.from(JSON.stringify({ ...claims, ...change })).toString('base64url')}.synthetic`
    const transport = vi.fn().mockResolvedValue(Response.json(body))
    await expect(createAuthProvider(config, transport).password('staff@example.test', 'synthetic')).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it.each([429, 500, 503])('does not retry refresh HTTP %i', async (status) => {
    const transport = vi.fn().mockImplementation(async () => new Response('private error', { status }))
    await expect(createAuthProvider(config, transport).refresh('synthetic-refresh')).rejects.toMatchObject({ kind: 'unavailable' })
    expect(transport).toHaveBeenCalledOnce()
  })

  it.each(['headers', 'body'] as const)('bounds a stalled provider %s even when transport ignores abort', async (stage) => {
    vi.useFakeTimers()
    try {
      const cancelled = vi.fn()
      const transport = vi.fn().mockImplementation(async () => {
        if (stage === 'headers') return new Promise<Response>(() => {})
        return new Response(new ReadableStream<Uint8Array>({ cancel: cancelled }))
      })
      const pending = createAuthProvider(config, transport).password('staff@example.test', 'synthetic-password')
      const outcome = pending.catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await outcome).toMatchObject({ kind: 'unavailable' })
      expect(transport).toHaveBeenCalledOnce()
      expect(transport.mock.calls[0][1].signal.aborted).toBe(true)
      if (stage === 'body') expect(cancelled).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })

  it('rejects an oversized streamed provider body and cancels it without retry', async () => {
    const cancelled = vi.fn()
    const transport = vi.fn().mockImplementation(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(1024 * 1024 + 1)) }, cancel: cancelled,
    })))
    await expect(createAuthProvider(config, transport).password('staff@example.test', 'synthetic-password')).rejects.toMatchObject({ kind: 'unavailable' })
    expect(transport).toHaveBeenCalledOnce()
    expect(cancelled).toHaveBeenCalledOnce()
  })

  it('logs out only the current provider session and accepts an empty 204 response', async () => {
    const transport = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    await expect(createAuthProvider(config, transport).logout('synthetic-access')).resolves.toBeUndefined()
    expect(transport).toHaveBeenCalledOnce()
    const [url, options] = transport.mock.calls[0]
    expect(url).toBe('https://auth.example.test/auth/v1/logout?scope=local')
    expect(options.headers.Authorization).toBe('Bearer synthetic-access')
    expect(options.headers.apikey).toBe(config.publicKey)
    expect(options.headers.apikey).not.toBe(config.adminKey)
  })

  it('keeps provider credential errors generic', async () => {
    const transport = vi.fn().mockResolvedValue(Response.json({ error_code: 'invalid_credentials', msg: 'private' }, { status: 400 }))
    await expect(createAuthProvider(config, transport).password('staff@example.test', 'wrong')).rejects.toMatchObject({ kind: 'invalid_credentials', message: 'Username atau password salah' })
  })

  it('requires ownership confirmation and never sends admin key for password login', async () => {
    const transport = vi.fn()
    await expect(createAuthProvider(config, transport).provision({ email: 'staff@example.test', password: 'synthetic', operationId: 'op', emailOwnershipConfirmed: false })).rejects.toThrow()
    expect(transport).not.toHaveBeenCalled()
  })

  it('performs only one remote attempt on refresh and sanitizes network failure', async () => {
    const transport = vi.fn().mockRejectedValue(new Error('private transport details'))
    await expect(createAuthProvider(config, transport).refresh('synthetic-refresh')).rejects.toMatchObject({ kind: 'unavailable' })
    expect(transport).toHaveBeenCalledOnce()
  })
})
