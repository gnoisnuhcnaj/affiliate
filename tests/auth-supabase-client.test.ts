import { describe, expect, it, vi } from 'vitest'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import type { SupabaseRuntimeConfig } from '@/lib/auth/runtime-config'

const config: SupabaseRuntimeConfig = { provider: 'supabase', url: 'https://auth.example.test', issuer: 'https://auth.example.test/auth/v1',
  publicKey: 'sb_publishable_test', adminKey: 'sb_secret_test', appOrigin: 'https://affiliate.example.test', organizationId: 'org', applicationId: 'affiliate' }
const subject = '00000000-0000-4000-8000-000000000001'
function tokenFor(tokenSubject = subject) {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const claims = Buffer.from(JSON.stringify({ iss: config.issuer, sub: tokenSubject, aud: 'authenticated', aal: 'aal1', exp })).toString('base64url')
  return `synthetic.${claims}.synthetic`
}
function response(email = 'staff@example.test', confirmed = new Date().toISOString()) {
  const exp = Math.floor(Date.now() / 1000) + 3600
  return Response.json({ access_token: tokenFor(), refresh_token: 'synthetic-refresh', expires_in: 3600,
    expires_at: exp, token_type: 'bearer',
    user: { id: subject, aud: 'authenticated', email, email_confirmed_at: confirmed, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } })
}

describe('official SDK server-only provider transport', () => {
  it('uses ordinary public-key password validation and preserves server-only credentials', async () => {
    const transport = vi.fn().mockResolvedValue(response())
    const provider = createAuthProvider(config, transport)
    const tokens = await provider.password('staff@example.test', 'synthetic-password')
    expect(tokens.subject).toBe(subject)
    expect(tokens.email).toBe('staff@example.test')
    expect(tokens.emailConfirmedAt).toBeTruthy()
    expect(tokens.refreshToken).toBe('synthetic-refresh')
    expect(transport).toHaveBeenCalledOnce()
    const [url, options] = transport.mock.calls[0]
    expect(url).toBe('https://auth.example.test/auth/v1/token?grant_type=password')
    expect(options.headers.apikey).toBe(config.publicKey)
    expect(options.redirect).toBe('error')
    expect(options.cache).toBe('no-store')
    expect(options.body).toContain('staff@example.test')
  })

  it('routes password, refresh, user, logout and admin calls internally while preserving public issuer', async () => {
    const internalUrl = 'http://shared-svc-auth-123:8000'
    const user = (await response().json()).user
    const transport = vi.fn().mockImplementation(async (input: string) => {
      const url = new URL(input)
      if (url.pathname.endsWith('/token')) return response()
      if (url.pathname.endsWith('/logout')) return new Response(null, { status: 204 })
      return Response.json(user)
    })
    const provider = createAuthProvider({ ...config, internalUrl }, transport)
    expect((await provider.password('staff@example.test', 'synthetic-password')).subject).toBe(subject)
    expect((await provider.refresh('synthetic-refresh')).subject).toBe(subject)
    expect(await provider.user('synthetic-access')).toEqual({ subject })
    await provider.logout('synthetic-access')
    await provider.provision({ email: 'staff@example.test', password: 'synthetic-password', operationId: 'operation', emailOwnershipConfirmed: true })
    for (const [input, options] of transport.mock.calls) {
      expect(new URL(input).origin).toBe(internalUrl)
      expect(new URL(input).pathname.startsWith('/auth/v1/')).toBe(true)
      expect(options.headers.apikey).toBe(new URL(input).pathname.includes('/admin/') ? config.adminKey : config.publicKey)
    }
    expect(transport).toHaveBeenCalledTimes(5)
  })

  it('keeps MFA factor/challenge/verify and assurance lookups on the internal transport', async () => {
    const internalUrl = 'http://shared-svc-auth-123:8000'
    const session = await response().json()
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
    session.access_token = `${header}.${session.access_token.split('.')[1]}.c3ludGhldGlj`
    session.user.factors = [{ id: 'factor', factor_type: 'totp', status: 'verified' }]
    const elevated = structuredClone(session)
    const claims = JSON.parse(Buffer.from(elevated.access_token.split('.')[1], 'base64url').toString('utf8'))
    elevated.access_token = `${header}.${Buffer.from(JSON.stringify({ ...claims, aal: 'aal2' })).toString('base64url')}.c3ludGhldGlj`
    const transport = vi.fn().mockImplementation(async (input: string) => {
      const path = new URL(input).pathname
      if (path.endsWith('/user')) return Response.json(session.user)
      if (path.endsWith('/challenge')) return Response.json({ id: 'challenge', expires_at: Math.floor(Date.now() / 1000) + 300 })
      if (path.endsWith('/verify')) return Response.json(elevated)
      return Response.json({ error_code: 'unexpected_request' }, { status: 400 })
    })
    const provider = createAuthProvider({ ...config, internalUrl }, transport)
    const tokens = { accessToken: session.access_token, refreshToken: session.refresh_token, accessExpiresAt: new Date(session.expires_at * 1000).toISOString() }
    expect(await provider.mfaStart(tokens)).toMatchObject({ factorId: 'factor', challengeId: 'challenge' })
    expect(await provider.mfaVerify(tokens, 'factor', 'challenge', '123456')).toMatchObject({ subject, assuranceLevel: 'aal2' })
    for (const [input, options] of transport.mock.calls) {
      expect(new URL(input).origin).toBe(internalUrl)
      expect(options.headers.apikey).toBe(config.publicKey)
    }
  })

  it('never accepts an internal token issuer or falls back to public on internal failure', async () => {
    const internalUrl = 'http://shared-svc-auth-123:8000'
    const body = await response().json()
    const claims = JSON.parse(Buffer.from(body.access_token.split('.')[1], 'base64url').toString('utf8'))
    body.access_token = `synthetic.${Buffer.from(JSON.stringify({ ...claims, iss: `${internalUrl}/auth/v1` })).toString('base64url')}.synthetic`
    for (const result of [Response.json(body), new Response(null, { status: 302, headers: { location: config.url } })]) {
      const transport = vi.fn().mockResolvedValue(result)
      await expect(createAuthProvider({ ...config, internalUrl }, transport).password('staff@example.test', 'synthetic-password')).rejects.toMatchObject({ kind: 'unavailable' })
      expect(transport).toHaveBeenCalledOnce()
      expect(String(transport.mock.calls[0][0])).toContain(internalUrl)
    }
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

  it('technically confirms invited accounts without claiming inbox ownership or sending mail', async () => {
    const transport = vi.fn().mockResolvedValue(Response.json({ id: subject }))
    await expect(createAuthProvider(config, transport).provisionInvited({ email: 'invite@example.test', password: 'synthetic-password', operationId: 'invited-operation' })).resolves.toEqual({ subject })
    expect(transport).toHaveBeenCalledOnce()
    const [url, options] = transport.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/auth/v1/admin/users')
    expect(options.headers.apikey).toBe(config.adminKey)
    expect(JSON.parse(options.body)).toMatchObject({ email_confirm: true, app_metadata: { provisioning_operation: 'invited-operation', provisioning_source: 'invitation', email_ownership_verified: false } })
  })

  it('supports unconfirmed provisioning, resend, signup/recovery codes, recovery and own-password changes through the constrained transport', async () => {
    const transport = vi.fn().mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname.endsWith('/admin/users')) return Response.json({ id: subject })
      if (url.pathname.endsWith('/resend')) return Response.json({})
      if (url.pathname.endsWith('/verify')) return Response.json(await response().json())
      if (url.pathname.endsWith('/recover')) return Response.json({})
      if (url.pathname.endsWith('/user') && init?.method === 'GET') return Response.json({ id: subject })
      if (url.pathname.endsWith('/user') && init?.method === 'PUT') return Response.json({ id: subject })
      if (url.pathname.endsWith('/logout')) return new Response(null, { status: 204 })
      return new Response(null, { status: 204 })
    })
    const provider = createAuthProvider(config, transport)
    await expect(provider.provisionUnconfirmed({ email: 'invite@example.test', password: 'synthetic-password123', operationId: 'op-123' })).resolves.toEqual({ subject })
    await provider.resendSignup('invite@example.test')
    await expect(provider.verifyEmailCode('invite@example.test', '123456', 'signup')).resolves.toMatchObject({ subject })
    await expect(provider.verifyEmailCode('invite@example.test', '123456', 'recovery')).resolves.toMatchObject({ subject })
    await provider.sendRecovery('invite@example.test')
    await expect(provider.changeOwnPassword(response().headers.get('x-token') ?? tokenFor(subject), 'another-password')).resolves.toEqual({ subject })

    const adminRequest = transport.mock.calls.find(([input]) => new URL(input instanceof Request ? input.url : String(input)).pathname.includes('/admin/'))
    expect(adminRequest?.[1].headers.apikey).toBe(config.adminKey)
    expect(JSON.parse(adminRequest?.[1].body).email_confirm).toBe(false)
    expect(JSON.parse(adminRequest?.[1].body).app_metadata.provisioning_operation).toBe('op-123')
    const resend = transport.mock.calls.find(([input]) => new URL(input instanceof Request ? input.url : String(input)).pathname.endsWith('/resend'))
    expect(JSON.parse(resend?.[1].body)).toMatchObject({ type: 'signup', email: 'invite@example.test' })
    const verifyCalls = transport.mock.calls.filter(([input]) => new URL(input instanceof Request ? input.url : String(input)).pathname.endsWith('/verify'))
    expect(verifyCalls.map(([, options]) => JSON.parse(options.body).type)).toEqual(['signup', 'recovery'])
    const recovery = transport.mock.calls.find(([input]) => new URL(input instanceof Request ? input.url : String(input)).pathname.endsWith('/recover'))
    expect(new URL(String(recovery?.[0])).searchParams.get('redirect_to')).toBe(`${config.appOrigin}/recover`)
    const userScoped = transport.mock.calls.filter(([input]) => new URL(input instanceof Request ? input.url : String(input)).pathname.endsWith('/user'))
    expect(userScoped.map(([, options]) => options.method)).toEqual(['GET', 'PUT'])
    expect(userScoped.every(([, options]) => options.headers.apikey === config.publicKey)).toBe(true)
    expect(userScoped.every(([, options]) => options.headers.Authorization === `Bearer ${tokenFor(subject)}`)).toBe(true)
    expect(transport.mock.calls.some(([input]) => new URL(input instanceof Request ? input.url : String(input)).pathname.includes('/token?grant_type=refresh_token'))).toBe(false)
    for (const [input] of transport.mock.calls) {
      const url = new URL(input instanceof Request ? input.url : String(input))
      expect(url.origin).toBe(new URL(config.url).origin)
      expect(url.pathname.startsWith('/auth/v1/')).toBe(true)
    }
  })

  it('logs out a verification-created session if trusted provider bindings fail', async () => {
    const invalid = await response('wrong@example.test').json()
    const transport = vi.fn().mockImplementation(async (input: string | URL | Request) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname.endsWith('/verify')) return Response.json({ ...invalid, user: { ...invalid.user, email: 'wrong@example.test' }, access_token: tokenFor('different-subject') })
      if (url.pathname.endsWith('/logout')) return new Response(null, { status: 204 })
      return new Response(null, { status: 204 })
    })
    await expect(createAuthProvider(config, transport).verifyEmailCode('invite@example.test', '123456', 'signup')).rejects.toMatchObject({ kind: 'unavailable' })
    expect(transport.mock.calls.some(([input]) => new URL(input instanceof Request ? input.url : String(input)).pathname.endsWith('/logout'))).toBe(true)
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

  it('distinguishes rejected access tokens (invalid_credentials) from transient provider unavailability on user lookup', async () => {
    const rejectedTransport = vi.fn().mockResolvedValue(Response.json({ error_code: 'bad_jwt', msg: 'invalid JWT' }, { status: 401 }))
    await expect(createAuthProvider(config, rejectedTransport).user('expired-access')).rejects.toMatchObject({ kind: 'invalid_credentials' })

    const outageTransport = vi.fn().mockResolvedValue(new Response('gateway timeout', { status: 503 }))
    await expect(createAuthProvider(config, outageTransport).user('valid-access')).rejects.toMatchObject({ kind: 'unavailable' })
  })
})
