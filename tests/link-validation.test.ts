import { describe, expect, it } from 'vitest'
import { detectPlatformByMarker, requireSafeLink } from '@/lib/link-validation'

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

/**
 * Which platform a link claims, by readable marker rather than host list.
 *
 * The whole point (2026-09-24): staff paste whatever the share sheet gave
 * them, so Shopee turns up as .co.id, .com, a country domain, a Tokopedia
 * storefront, or shp.ee. A host allowlist rejected the valid ones and would
 * need editing for every new variant that appeared.
 */
describe('detectPlatformByMarker', () => {
  it('reads the platform off a readable substring, whatever the domain', () => {
    expect(detectPlatformByMarker('https://shopee.co.id/produk-x')).toBe('shopee')
    expect(detectPlatformByMarker('https://shopee.com/produk-x')).toBe('shopee')
    expect(detectPlatformByMarker('http://shopee.co.id/produk-x')).toBe('shopee')
    expect(detectPlatformByMarker('https://shopee.com.br/loja')).toBe('shopee')
    expect(detectPlatformByMarker('https://shopee.ph/p')).toBe('shopee')
  })

  it('accepts the Shopee shortener, which contains no "shopee"', () => {
    // `shp.ee` is Shopee's own shortener. Without this it would be rejected by
    // the very rule meant to accept Shopee links.
    expect(detectPlatformByMarker('https://shp.ee/abc123')).toBe('shopee')
  })

  it('accepts a Tokopedia storefront — the same programme', () => {
    // Agreed 2026-08-31; `lib/products.ts` lists it for the same reason.
    expect(detectPlatformByMarker('https://tokopedia.com/shopee-seru')).toBe('shopee')
  })

  it('matches regardless of letter case', () => {
    expect(detectPlatformByMarker('https://SHOPEE.CO.ID/x')).toBe('shopee')
  })

  it('still names the OTHER platforms, so a mis-paste is caught', () => {
    expect(detectPlatformByMarker('https://facebook.com/post/1')).toBe('facebook')
    expect(detectPlatformByMarker('https://www.threads.net/@x')).toBe('threads')
    expect(detectPlatformByMarker('https://instagram.com/p/x')).toBe('instagram')
    expect(detectPlatformByMarker('https://tiktok.com/@x')).toBe('tiktok')
  })

  it('claims nothing for an unrecognized host, which the caller must allow', () => {
    // Null is permissive on purpose: a shortener says nothing about which
    // platform it belongs to, and refusing it would reject a fine link.
    expect(detectPlatformByMarker('https://bit.ly/abc123')).toBeNull()
    expect(detectPlatformByMarker('')).toBeNull()
  })

  it('is not fooled by the marker appearing in a path of another platform', () => {
    // `facebook.com/shopee` names Facebook, and the check runs in insertion
    // order, so Facebook wins. The operator pasted into the wrong field —
    // exactly what this gate exists to catch.
    expect(detectPlatformByMarker('https://facebook.com/shopee')).toBe('facebook')
  })
})
