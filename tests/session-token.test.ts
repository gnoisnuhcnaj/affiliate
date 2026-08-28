import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createSessionToken, parseSessionToken, SESSION_TTL_MS, verifySessionToken } from '@/lib/dashboard-auth'

// The proxy re-implements verification with WebCrypto (edge runtime). This
// inline mirror — copied from proxy.ts — must agree with the node:crypto lib.
async function webCryptoVerify(token: string, secret: string): Promise<boolean> {
  const parts = token.split('.')
  if (parts.length !== 3) return false
  const [memberId, expiresAtStr, macHex] = parts
  if (!memberId || !/^\d+$/.test(expiresAtStr)) return false
  if (Number(expiresAtStr) <= Date.now()) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${memberId}.${expiresAtStr}`))
  const expectedHex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')
  if (macHex.length !== expectedHex.length) return false
  let diff = 0
  for (let i = 0; i < expectedHex.length; i++) diff |= macHex.charCodeAt(i) ^ expectedHex.charCodeAt(i)
  return diff === 0
}

// Tests run with no SESSION_SECRET/DASHBOARD_PASSWORD — inject one.
function withSecret<T>(fn: () => T): T {
  process.env.SESSION_SECRET = 'test-secret'
  try {
    return fn()
  } finally {
    delete process.env.SESSION_SECRET
  }
}

describe('session token v2 (ADR-0010)', () => {
  it('roundtrips a fresh token with a member id', () => {
    withSecret(() => {
      const token = createSessionToken('abc123')
      const parsed = parseSessionToken(token)
      expect(parsed?.memberId).toBe('abc123')
      expect(parsed!.expiresAt).toBeGreaterThan(Date.now())
      expect(parsed!.expiresAt).toBeLessThanOrEqual(Date.now() + SESSION_TTL_MS + 1000)
      expect(verifySessionToken(token)).toBe(true)
    })
  })

  it('rejects legacy 2-part shared-password tokens (forced re-login cutover)', () => {
    withSecret(() => {
      const legacy = `${Date.now() + 60_000}.${createHmac('sha256', 'test-secret').update(String(Date.now() + 60_000)).digest('hex')}`
      expect(parseSessionToken(legacy)).toBeNull()
      expect(verifySessionToken(legacy)).toBe(false)
    })
  })

  it('rejects expired, tampered, and malformed tokens', () => {
    withSecret(() => {
      // expired
      const expired = createSessionToken('m1', new Date(Date.now() - SESSION_TTL_MS - 5000))
      expect(parseSessionToken(expired)).toBeNull()

      // tampered member id
      const token = createSessionToken('m1')
      const [p1, p2, p3] = token.split('.')
      expect(parseSessionToken(`other.${p2}.${p3}`)).toBeNull()
      // tampered mac
      expect(parseSessionToken(`${p1}.${p2}.${'0'.repeat(64)}`)).toBeNull()
      // wrong secret
      process.env.SESSION_SECRET = 'other-secret'
      expect(verifySessionToken(token)).toBe(false)
      process.env.SESSION_SECRET = 'test-secret'
      // malformed shapes
      expect(verifySessionToken(undefined)).toBe(false)
      expect(verifySessionToken('')).toBe(false)
      expect(verifySessionToken('a.b')).toBe(false)
      expect(verifySessionToken('a.b.c.d')).toBe(false)
      expect(verifySessionToken(`m.${'notdigits'}.deadbeef`)).toBe(false)
    })
  })

  it('node-signed tokens verify under the WebCrypto mirror and vice versa', async () => {
    const nodeToken = withSecret(() => createSessionToken('parity'))
    expect(await webCryptoVerify(nodeToken, 'test-secret')).toBe(true)
    expect(await webCryptoVerify(nodeToken, 'wrong-secret')).toBe(false)

    // WebCrypto-signed (proxy-side semantics) — verify with node:crypto lib.
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode('test-secret'),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const payload = `parity2.${Date.now() + 60_000}`
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
    const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')
    withSecret(() => {
      expect(verifySessionToken(`${payload}.${hex}`)).toBe(true)
    })
  })
})
