import { describe, expect, it } from 'vitest'
import { hasPlatformLogo, platformLogo } from '@/lib/platform-logo'

/**
 * The brand marks are the fastest thing to recognise on a screen listing
 * platforms, so a wrong or missing logo is a real defect — not cosmetics.
 */
describe('platformLogo', () => {
  it('returns the brand mark for every platform the app posts to', () => {
    expect(platformLogo('tiktok')).toBe('/platform/tiktok.png')
    expect(platformLogo('facebook')).toBe('/platform/facebook.png')
    expect(platformLogo('shopee')).toBe('/platform/shopee.png')
    expect(platformLogo('threads')).toBe('/platform/threads.png')
  })

  it('matches regardless of the casing the row was stored with', () => {
    expect(platformLogo('TikTok')).toBe('/platform/tiktok.png')
    expect(platformLogo('FACEBOOK')).toBe('/platform/facebook.png')
  })

  it('returns null for a platform with no logo, so callers must fall back', () => {
    // A placeholder here would silently render a wrong mark; null forces the
    // caller to decide.
    expect(platformLogo('instagram')).toBeNull()
    expect(platformLogo('')).toBeNull()
    expect(platformLogo(null)).toBeNull()
    expect(platformLogo(undefined)).toBeNull()
  })

  it('reports presence without leaking the path', () => {
    expect(hasPlatformLogo('shopee')).toBe(true)
    expect(hasPlatformLogo('instagram')).toBe(false)
  })
})
