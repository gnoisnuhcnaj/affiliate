import { describe, expect, it } from 'vitest'
import { MAX_PHOTO_BYTES, effectiveAffiliateLink, safePhotoFilename, validatePhoto } from '@/lib/photos'

describe('validatePhoto', () => {
  it('accepts jpg, png, webp under the size limit', () => {
    expect(validatePhoto('image/jpeg', 1024)).toBeNull()
    expect(validatePhoto('image/png', 1024)).toBeNull()
    expect(validatePhoto('image/webp', 1024)).toBeNull()
  })

  it('rejects other content types', () => {
    expect(validatePhoto('image/gif', 1024)).toMatch(/Format/)
  })

  it('rejects files over 10MB', () => {
    expect(validatePhoto('image/png', MAX_PHOTO_BYTES + 1)).toMatch(/10MB/)
  })
})

describe('safePhotoFilename', () => {
  it('accepts plain filenames', () => {
    expect(safePhotoFilename('abc123.jpg')).toBe(true)
  })

  it('rejects traversal and separators', () => {
    expect(safePhotoFilename('../x.jpg')).toBe(false)
    expect(safePhotoFilename('a/b.jpg')).toBe(false)
    expect(safePhotoFilename('..')).toBe(false)
  })
})

describe('effectiveAffiliateLink', () => {
  it('prefers the product-linked Shopee link', () => {
    expect(effectiveAffiliateLink({ affiliateLink: 'https://old.link', shopeeLink: 'https://new.link' })).toBe('https://new.link')
  })

  it('falls back to the legacy link when the photo has no product link', () => {
    expect(effectiveAffiliateLink({ affiliateLink: 'https://old.link', shopeeLink: null })).toBe('https://old.link')
  })

  it('falls back when the product link snapshot is an empty string', () => {
    expect(effectiveAffiliateLink({ affiliateLink: 'https://old.link', shopeeLink: '' })).toBe('https://old.link')
  })
})
