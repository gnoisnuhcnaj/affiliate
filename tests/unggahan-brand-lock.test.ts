import { describe, expect, it } from 'vitest'
import { selectableProductIds } from '@/lib/api-unggahan'

const PRODUCTS = [
  { id: 'serum-a', brand: 'Livou' },
  { id: 'serum-b', brand: 'Livou' },
  { id: 'toner-c', brand: 'Glowya' },
]

describe('selectableProductIds — aturan satu-brand khusus TikTok', () => {
  it('allows every product before the first pick on any platform', () => {
    expect(selectableProductIds(PRODUCTS, 'tiktok', [])).toEqual(new Set(['serum-a', 'serum-b', 'toner-c']))
    expect(selectableProductIds(PRODUCTS, 'shopee', [])).toEqual(new Set(['serum-a', 'serum-b', 'toner-c']))
  })

  it('locks other brands once the first TikTok product is picked', () => {
    const selectable = selectableProductIds(PRODUCTS, 'tiktok', ['serum-a'])
    expect(selectable).toEqual(new Set(['serum-a', 'serum-b']))
  })

  it('keeps a foreign-brand pick selectable after a platform switch so the lock can be released', () => {
    // Picked on Instagram, then switched to TikTok — the odd one out must
    // remain clickable (removable), everything else locked to its brand.
    const selectable = selectableProductIds(PRODUCTS, 'tiktok', ['toner-c'])
    expect(selectable).toEqual(new Set(['toner-c']))
  })

  it('stays open on non-TikTok platforms even with mixed brands selected', () => {
    for (const platform of ['shopee', 'instagram', 'facebook', 'threads']) {
      expect(selectableProductIds(PRODUCTS, platform, ['toner-c', 'serum-a'])).toEqual(
        new Set(['serum-a', 'serum-b', 'toner-c']),
      )
    }
  })

  it('releases the lock when the last pick is removed', () => {
    expect(selectableProductIds(PRODUCTS, 'tiktok', ['serum-a'])).toEqual(new Set(['serum-a', 'serum-b']))
    expect(selectableProductIds(PRODUCTS, 'tiktok', [])).toEqual(new Set(['serum-a', 'serum-b', 'toner-c']))
  })

  it('ignores unknown ids in the selection instead of crashing', () => {
    expect(selectableProductIds(PRODUCTS, 'tiktok', ['hilang'])).toEqual(new Set(['serum-a', 'serum-b', 'toner-c']))
  })
})
