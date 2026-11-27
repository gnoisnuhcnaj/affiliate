import { describe, expect, it } from 'vitest'
import { MAX_PHOTO_BYTES, contentObjectKey, defaultComment, deriveJenis, downloadPhotoFilename, extensionFor, formatContentCode, isVideoType, libraryItemLabel, mediaKindFor, productLinkRow, productObjectKey, safePhotoFilename, storageDatePart, validatePhoto } from '@/lib/photos'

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

describe('defaultComment', () => {
  it('seeds one catalog link per line, tiktok omitted when absent', () => {
    expect(
      defaultComment([
        { shopeeLink: 'https://s1', tiktokLink: 'https://t1' },
        { shopeeLink: 'https://s2', tiktokLink: null },
      ]),
    ).toBe('https://s1\nhttps://t1\nhttps://s2')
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

describe('storage object keys', () => {
  const noonWib = new Date('2026-08-26T12:00:00+07:00')

  it('storageDatePart renders the WIB calendar date compactly', () => {
    expect(storageDatePart(noonWib)).toBe('20260826')
    // A 23:59 WIB moment stays on its own calendar day, not the next UTC one.
    expect(storageDatePart(new Date('2026-08-26T23:59:00+07:00'))).toBe('20260826')
  })

  it('contentObjectKey prefixes content media with photo/video kind + create date', () => {
    expect(contentObjectKey('aB3xY9', 'photo', 'jpg', noonWib)).toBe('affiliate_content_photo_20260826_aB3xY9.jpg')
    expect(contentObjectKey('Rt9Lc4', 'video', 'mp4', noonWib)).toBe('affiliate_content_video_20260826_Rt9Lc4.mp4')
  })

  it('productObjectKey slugs brand and product name into the key', () => {
    // _ separates fields; - joins words inside one label.
    expect(productObjectKey('Bw7Np2', 'webp', { brand: 'A&B', name: 'Dress (v2)' }, noonWib)).toBe(
      'affiliate_brandproduct_A-B_Dress-v2_20260826_Bw7Np2.webp',
    )
    // Missing labels collapse instead of producing dangling separators.
    expect(productObjectKey('x', 'jpg', { brand: ' ', name: '' }, noonWib)).toBe(
      'affiliate_brandproduct_tanpa-nama_20260826_x.jpg',
    )
    // Multi-word brand and name stay dash-joined per label.
    expect(productObjectKey('y', 'png', { brand: 'Livou', name: 'Serum Glowing' }, noonWib)).toBe(
      'affiliate_brandproduct_Livou_Serum-Glowing_20260826_y.png',
    )
  })

  it('generated keys pass safePhotoFilename (flat, slash-free)', () => {
    expect(safePhotoFilename(contentObjectKey('aB3xY9', 'photo', 'png', noonWib))).toBe(true)
    expect(safePhotoFilename(productObjectKey('x', 'jpg', { brand: 'Livou', name: 'Serum' }, noonWib))).toBe(true)
  })
})

describe('formatContentCode', () => {
  it('pads the sequence number and suffixes the jenis letter (S/C/R)', () => {
    expect(formatContentCode(1, 'single_photo')).toBe('001-S')
    expect(formatContentCode(12, 'carousel')).toBe('012-C')
    expect(formatContentCode(123, 'reel')).toBe('123-R')
  })

  it('clamps below 1 and falls back to S for unknown jenis', () => {
    expect(formatContentCode(0, 'reel')).toBe('001-R')
    expect(formatContentCode(-5, 'whatever')).toBe('001-S')
  })
})

describe('deriveJenis', () => {
  const photo = { kind: 'photo' as const }
  const video = { kind: 'video' as const }

  it('satu foto → single_photo', () => {
    expect(deriveJenis([photo])).toBe('single_photo')
  })

  it('satu video → reel', () => {
    expect(deriveJenis([video])).toBe('reel')
  })

  it('lebih dari satu media → carousel, apa pun campurannya', () => {
    expect(deriveJenis([photo, photo])).toBe('carousel')
    expect(deriveJenis([photo, photo, photo])).toBe('carousel')
    expect(deriveJenis([video, video])).toBe('carousel')
    expect(deriveJenis([photo, video])).toBe('carousel')
    expect(deriveJenis([video, photo, video])).toBe('carousel')
  })

  it('tanpa media → null (jenis belum bisa ditentukan)', () => {
    expect(deriveJenis([])).toBeNull()
  })
})

describe('isVideoType', () => {
  it('mengenali tipe video yang diterima dan menolak yang lain', () => {
    expect(isVideoType('video/mp4')).toBe(true)
    expect(isVideoType('video/webm')).toBe(true)
    expect(isVideoType('video/quicktime')).toBe(true)
    expect(isVideoType('image/png')).toBe(false)
    expect(isVideoType('video/x-matroska')).toBe(false)
  })
})

describe('mediaKindFor', () => {
  it('membaca jenis dari ekstensi key storage', () => {
    expect(mediaKindFor('affiliate_content_video_20260830_ab12.mp4')).toBe('video')
    expect(mediaKindFor('affiliate_content_video_20260830_ab12.webm')).toBe('video')
    expect(mediaKindFor('affiliate_content_video_20260830_ab12.mov')).toBe('video')
    expect(mediaKindFor('affiliate_content_photo_20260830_ab12.jpg')).toBe('photo')
    expect(mediaKindFor('affiliate_content_photo_20260830_ab12.png')).toBe('photo')
    expect(mediaKindFor('affiliate_content_photo_20260830_ab12.webp')).toBe('photo')
  })

  it('huruf besar ekstensi tetap dikenali', () => {
    expect(mediaKindFor('reel.MP4')).toBe('video')
  })

  it('key tanpa ekstensi video dianggap foto (fallback aman)', () => {
    expect(mediaKindFor('affiliate_content_photo_20260830_ab12.bin')).toBe('photo')
  })
})

describe('libraryItemLabel', () => {
  it('falls back to the ID Content last, before the bare placeholder', () => {
    expect(libraryItemLabel({ judul: null, brand: 'Livou', productName: 'Dress' })).toBe('Livou · Dress')
    expect(libraryItemLabel({ judul: null, products: [{ brand: 'A', productName: 'B' }], contentCode: '007-C' })).toBe(
      'A · B',
    )
    expect(libraryItemLabel({ judul: null, contentCode: '007-C' })).toBe('007-C')
    expect(libraryItemLabel({ judul: null })).toBe('(tanpa nama)')
  })
})

describe('productLinkRow', () => {
  it('snapshots identity + both catalog links at the given position (ADR-0008)', () => {
    const product = {
      id: 'p1',
      brand: 'Livou',
      name: 'Yellow Dress',
      photoFilename: 'p.jpg',
      shopeeLink: 'https://shopee.co.id/livou/dress',
      tiktokLink: 'https://www.tiktok.com/shop/dress',
      picName: 'Andi',
      picMemberId: null,
      workspaceId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    expect(productLinkRow(product, 2)).toEqual({
      productId: 'p1',
      position: 2,
      shopeeLink: 'https://shopee.co.id/livou/dress',
      tiktokLink: 'https://www.tiktok.com/shop/dress',
      affiliateLink: 'https://shopee.co.id/livou/dress', // mirror of shopee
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
      picMemberId: null,
      workspaceId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    expect(productLinkRow(product, 1).tiktokLink).toBeNull()
  })
})
