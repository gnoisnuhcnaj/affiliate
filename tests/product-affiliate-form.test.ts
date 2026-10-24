import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../components/new-product-dialog.tsx', import.meta.url), 'utf8')

describe('kolom affiliate tabel produk', () => {
  it('menghapus kolom link dan akun affiliate TikTok tetapi mempertahankan Shopee dan link produk TikTok', () => {
    const table = readFileSync(new URL('../components/products-list.tsx', import.meta.url), 'utf8')
    expect(table).not.toContain("id: 'affiliateTiktokLink'")
    expect(table).not.toContain("id: 'affiliateTiktokAccount'")
    expect(table).toContain("id: 'affiliateShopeeLink'")
    expect(table).toContain("id: 'affiliateShopeeAccount'")
    expect(table).toContain("id: 'tiktokLink'")
  })
})

describe('affiliate pada form produk baru', () => {
  it('mewajibkan pasangan link dan akun Shopee bagi staff berhak pada form dan API', () => {
    expect(source).toContain('Boolean(affiliateShopeeLink.trim()) && Boolean(affiliateShopeeAccountId)')
    expect(source).toContain("{affiliateLinkLabel('shopee')} (wajib)")
    const api = readFileSync(new URL('../app/api/products/route.ts', import.meta.url), 'utf8')
    expect(api).toContain('requireAffiliateLinkAccess(auth).ok && (!affiliateShopeeLink || !affiliateShopeeAccountId)')
  })

  it('menghapus field dan payload affiliate TikTok tanpa menghapus link produk langsung', () => {
    expect(source).not.toContain('affiliateTiktok')
    expect(source).not.toContain('affiliate-tiktok')
    expect(source).toContain("form.append('tiktokLink', tiktokLink.trim())")
  })

  it('menampilkan keterangan tanpa input affiliate untuk staff tanpa akses', () => {
    expect(source).toContain('{showAffiliateFields && (')
    expect(source).toMatch(/\{!showAffiliateFields && \([\s\S]*?Hanya bisa diisi oleh staff yang memiliki akses\./)
    expect(source).toContain('if (showAffiliateFields && affiliateShopeeLink.trim() && affiliateShopeeAccountId)')
  })
})
