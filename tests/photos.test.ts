import { describe, expect, it } from 'vitest'
import { MAX_PHOTO_BYTES, downloadPhotoFilename, effectiveAffiliateLink, extensionFor, productLinkSnapshot, safePhotoFilename, validatePhoto } from '@/lib/photos'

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

describe('downloadPhotoFilename', () => {
  it('builds a slug from brand and name with the storage extension', () => {
    expect(downloadPhotoFilename('abc123.webp', { brand: 'Livou', name: 'Yellow Dress' })).toBe('Livou-Yellow-Dress.webp')
  })

  it('keeps only letters and digits, collapsing the rest to dashes', () => {
    expect(downloadPhotoFilename('abc.jpg', { brand: 'A&B', name: 'Dress (v2)' })).toBe('A-B-Dress-v2.jpg')
  })

  it('uses name alone when brand is missing', () => {
    expect(downloadPhotoFilename('abc.png', { brand: '', name: 'Tote' })).toBe('Tote.png')
  })

  it('falls back to the storage filename when no label survives', () => {
    expect(downloadPhotoFilename('abc123.jpg', { brand: ' ', name: undefined })).toBe('abc123.jpg')
    expect(downloadPhotoFilename('abc123.jpg', null)).toBe('abc123.jpg')
  })

  it('keeps unicode letters intact', () => {
    expect(downloadPhotoFilename('abc.jpg', { brand: 'Livou', name: 'Gamis Élegan' })).toBe('Livou-Gamis-Élegan.jpg')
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

describe('extensionFor', () => {
  it('maps image types and falls back to bin', () => {
    expect(extensionFor('image/jpeg')).toBe('jpg')
    expect(extensionFor('image/png')).toBe('png')
    expect(extensionFor('image/webp')).toBe('webp')
    expect(extensionFor('application/octet-stream')).toBe('bin')
  })
})

describe('productLinkSnapshot', () => {
  it('copies both links plus display fields from a product', () => {
    const product = {
      id: 'p1',
      brand: 'Livou',
      name: 'Yellow Dress',
      photoFilename: 'p.jpg',
      shopeeLink: 'https://shopee.co.id/livou/dress',
      tiktokLink: 'https://www.tiktok.com/shop/dress',
      picName: 'Andi',
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    expect(productLinkSnapshot(product)).toEqual({
      productId: 'p1',
      shopeeLink: 'https://shopee.co.id/livou/dress',
      tiktokLink: 'https://www.tiktok.com/shop/dress',
      affiliateLink: 'https://shopee.co.id/livou/dress', // legacy column kept in sync
      productName: 'Yellow Dress',
      brand: 'Livou',
    })
  })

  it('keeps tiktokLink null when the product has none', () => {
    const product = {
      id: 'p2',
      brand: 'Livou',
      name: 'Tote',
      photoFilename: 'p.jpg',
      shopeeLink: 'https://shopee.co.id/livou/tote',
      tiktokLink: null,
      picName: 'Andi',
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    expect(productLinkSnapshot(product).tiktokLink).toBeNull()
  })
})
