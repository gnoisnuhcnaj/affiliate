import { describe, expect, it } from 'vitest'
import {
  affiliateAccountLabel,
  affiliateLinkLabel,
  affiliatePlatformName,
} from '@/lib/affiliate-labels'

/**
 * The "Affiliate - " prefix is the point of these labels: on the Brand Product
 * table, a bare "Link Shopee" sits beside "Link produk Shopee" and the two read
 * as the same column. They are not — one earns a commission, the other is the
 * catalog fallback. If the prefix is ever dropped, these fail.
 */
describe('label affiliate', () => {
  it('memakai awalan "Affiliate - " agar tidak tertukar dengan link produk', () => {
    expect(affiliateLinkLabel('shopee')).toBe('Affiliate - Link Shopee')
    expect(affiliateLinkLabel('tiktok')).toBe('Affiliate - Link TikTok')
  })

  it('kolom akunnya juga berawalan "Affiliate - "', () => {
    expect(affiliateAccountLabel('shopee')).toBe('Affiliate - Akun Shopee')
    expect(affiliateAccountLabel('tiktok')).toBe('Affiliate - Akun TikTok')
  })

  it('link dan akun tidak pernah menghasilkan label yang sama', () => {
    // Kalau dua kolom ini identik, operator tidak bisa membedakan mana
    // linknya dan mana pemiliknya.
    for (const platform of ['shopee', 'tiktok'] as const) {
      expect(affiliateLinkLabel(platform)).not.toBe(affiliateAccountLabel(platform))
    }
  })

  it('nama platform dari string bebas jatuh ke nilainya sendiri', () => {
    expect(affiliatePlatformName('shopee')).toBe('Shopee')
    expect(affiliatePlatformName('tiktok')).toBe('TikTok')
    expect(affiliatePlatformName('instagram')).toBe('instagram')
  })
})
