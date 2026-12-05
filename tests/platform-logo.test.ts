import { describe, expect, it } from 'vitest'
import { hasPlatformLogo, logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'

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
    expect(platformLogo('instagram')).toBe('/platform/instagram.svg')
  })

  it('matches regardless of the casing the row was stored with', () => {
    expect(platformLogo('TikTok')).toBe('/platform/tiktok.png')
    expect(platformLogo('FACEBOOK')).toBe('/platform/facebook.png')
  })

  it('returns null for a platform with no logo, so callers must fall back', () => {
    // A placeholder here would silently render a wrong mark; null forces the
    // caller to decide.
    expect(platformLogo('youtube')).toBeNull()
    expect(platformLogo('')).toBeNull()
    expect(platformLogo(null)).toBeNull()
    expect(platformLogo(undefined)).toBeNull()
  })

  it('reports presence without leaking the path', () => {
    expect(hasPlatformLogo('shopee')).toBe(true)
    expect(hasPlatformLogo('instagram')).toBe(true)
    expect(hasPlatformLogo('youtube')).toBe(false)
  })
})

describe('logoInvertsOnDark', () => {
  it('inverts the near-black monochrome marks, which vanish on the dark theme', () => {
    expect(logoInvertsOnDark('tiktok')).toBe(true)
    expect(logoInvertsOnDark('threads')).toBe(true)
  })

  it('leaves the colourful marks alone, so their brand colours stay true', () => {
    expect(logoInvertsOnDark('facebook')).toBe(false)
    expect(logoInvertsOnDark('shopee')).toBe(false)
    expect(logoInvertsOnDark('instagram')).toBe(false)
  })

  it('is false for unknown and empty input, never crashing a caller', () => {
    expect(logoInvertsOnDark('youtube')).toBe(false)
    expect(logoInvertsOnDark('')).toBe(false)
    expect(logoInvertsOnDark(null)).toBe(false)
    expect(logoInvertsOnDark(undefined)).toBe(false)
  })
})
