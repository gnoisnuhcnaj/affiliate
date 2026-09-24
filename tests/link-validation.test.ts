import { describe, expect, it } from 'vitest'
import { requireSafeLink } from '@/lib/link-validation'

/**
 * The gate the manual-posting form runs before submitting, and the one the API
 * runs before recording.
 *
 * Its job is NOT "is this https" any more — `http` was allowed on 2026-09-24
 * because operators paste what their browser showed. Its job is "is this a
 * link that can be rendered as an anchor without executing something", which
 * is why the scheme allowlist below is the part worth pinning.
 */
describe('requireSafeLink', () => {
  it('accepts https', () => {
    expect(requireSafeLink('https://shopee.co.id/produk')).toBeNull()
  })

  it('accepts http — a pasted share link is not the operator\'s fault (2026-09-24)', () => {
    // The original rule was https-only. Requiring it meant staff retyped the
    // scheme to satisfy a rule that protected nothing once the allowlist
    // below exists.
    expect(requireSafeLink('http://shopee.co.id/produk')).toBeNull()
  })

  it('rejects an empty link', () => {
    expect(requireSafeLink('')).toBe('Link wajib diisi')
    expect(requireSafeLink('   ')).toBe('Link wajib diisi')
  })

  it('rejects a bare host with no scheme', () => {
    // `new URL('shopee.co.id/x')` succeeds as a RELATIVE path with no host,
    // so this would store a link that resolves against our own domain.
    expect(requireSafeLink('shopee.co.id/produk')).toBe('Link tidak valid')
  })

  it('rejects text that is not a URL at all', () => {
    expect(requireSafeLink('bukan-url')).toBe('Link tidak valid')
  })

  it('rejects a javascript: URL', () => {
    // Stored XSS: the value is later rendered as an anchor href.
    expect(requireSafeLink('javascript:alert(1)')).toBe(
      'Link harus diawali http:// atau https://',
    )
  })

  it('rejects a data: URL', () => {
    expect(requireSafeLink('data:text/html,<script>alert(1)</script>')).toBe(
      'Link harus diawali http:// atau https://',
    )
  })

  it('rejects a scheme with no host', () => {
    // `http://` alone parses with an empty hostname.
    expect(requireSafeLink('http://')).toBe('Link tidak valid')
  })

  it('is not fooled by uppercase schemes', () => {
    // The URL parser lowercases the protocol, so the allowlist check sees
    // "javascript:" for "JavaScript:".
    expect(requireSafeLink('JavaScript:alert(1)')).toBe(
      'Link harus diawali http:// atau https://',
    )
    expect(requireSafeLink('HTTPS://shopee.co.id/x')).toBeNull()
  })
})
