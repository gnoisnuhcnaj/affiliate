import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readAuthJson, safeLoginRedirect, sameOriginMutation } from '@/lib/auth/request-security'

beforeEach(() => vi.stubEnv('AUTH_APP_ORIGIN', ''))
afterEach(() => vi.unstubAllEnvs())

describe('browser authentication request security', () => {
  it('uses the configured public origin behind an internal reverse proxy', () => {
    vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
    const request = new Request('http://0.0.0.0:3000/api/setup/owner', { headers: { origin: 'https://affiliate.example.test' } })
    expect(sameOriginMutation(request)).toBe(true)
    for (const origin of ['https://other.example.test', 'http://0.0.0.0:3000', 'null']) {
      expect(sameOriginMutation(new Request(request.url, { headers: { origin, 'x-forwarded-host': 'affiliate.example.test', 'x-forwarded-proto': 'https' } }))).toBe(false)
    }
    expect(sameOriginMutation(new Request(request.url))).toBe(false)
  })

  it('normalizes configured root slash but rejects malformed trusted origins', () => {
    const request = new Request('http://internal:3000/api/setup/owner', { headers: { origin: 'https://affiliate.example.test' } })
    vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test/')
    expect(sameOriginMutation(request)).toBe(true)
    for (const configured of ['not-url', 'null', 'https://user:pass@affiliate.example.test', 'https://affiliate.example.test/path', 'https://affiliate.example.test?key=x', 'https://affiliate.example.test#x']) {
      vi.stubEnv('AUTH_APP_ORIGIN', configured)
      expect(sameOriginMutation(request)).toBe(false)
    }
  })

  it('does not trust forwarded headers when no canonical origin is configured', () => {
    expect(sameOriginMutation(new Request('http://internal:3000/api/setup/owner', { headers: { origin: 'https://affiliate.example.test',
      'x-forwarded-host': 'affiliate.example.test', 'x-forwarded-proto': 'https' } }))).toBe(false)
  })
  it('accepts only same-origin mutation requests', () => {
    expect(sameOriginMutation(new Request('https://app.example.test/api/auth/login', { headers: { origin: 'https://app.example.test' } }))).toBe(true)
    expect(sameOriginMutation(new Request('https://app.example.test/api/auth/login', { headers: { origin: 'https://other.example.test' } }))).toBe(false)
    expect(sameOriginMutation(new Request('https://app.example.test/api/auth/login'))).toBe(false)
  })
  it('limits actual JSON body bytes and handles invalid input', async () => {
    expect(await readAuthJson(new Request('https://app.example.test', { method: 'POST', body: JSON.stringify({ code: '123456' }) }))).toEqual({ code: '123456' })
    expect(await readAuthJson(new Request('https://app.example.test', { method: 'POST', body: 'x'.repeat(9000) }))).toBeNull()
    expect(await readAuthJson(new Request('https://app.example.test', { method: 'POST', body: 'not-json' }))).toBeNull()
  })
  it('bounds a request body that never finishes and cancels its reader', async () => {
    vi.useFakeTimers()
    try {
      const cancelled = vi.fn()
      const body = new ReadableStream<Uint8Array>({ cancel: cancelled })
      const pending = readAuthJson(new Request('https://app.example.test', { method: 'POST', body, duplex: 'half' } as RequestInit))
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await pending).toBeNull()
      expect(cancelled).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })
  it('rejects protocol-relative, backslash and whitespace redirects', () => {
    for (const value of [null, 'https://evil.test', '//evil.test', '/\\evil.test', '/\nevil.test', '/ /evil.test']) expect(safeLoginRedirect(value)).toBe('/')
    expect(safeLoginRedirect('/content?tab=library')).toBe('/content?tab=library')
  })
})
