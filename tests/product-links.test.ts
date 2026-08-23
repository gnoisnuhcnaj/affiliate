import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { affiliateAccounts, productAffiliateLinks, products } from '@/db/schema'
import { effectiveProductLinks } from '@/lib/products'

describe('effectiveProductLinks', () => {
  const base = { directShopeeLink: null as string | null, directTiktokLink: null as string | null }

  it('prefers the registered affiliate link over the direct catalog link', () => {
    const result = effectiveProductLinks({
      ...base,
      directShopeeLink: 'https://shopee.co.id/product',
      affiliateLinks: [{ platform: 'shopee', link: 'https://s.shopee.co.id/xyz' }],
    })
    expect(result).toEqual({ shopee: 'https://s.shopee.co.id/xyz', tiktok: null })
  })

  it('falls back to the direct catalog link when no affiliate link exists', () => {
    const result = effectiveProductLinks({
      directShopeeLink: 'https://shopee.co.id/product',
      directTiktokLink: 'https://www.tiktok.com/shop/p',
      affiliateLinks: [],
    })
    expect(result).toEqual({ shopee: 'https://shopee.co.id/product', tiktok: 'https://www.tiktok.com/shop/p' })
  })

  it('resolves platforms independently', () => {
    const result = effectiveProductLinks({
      directShopeeLink: 'https://shopee.co.id/product',
      directTiktokLink: 'https://www.tiktok.com/shop/p',
      affiliateLinks: [{ platform: 'tiktok', link: 'https://vt.tiktok.com/aff' }],
    })
    expect(result).toEqual({ shopee: 'https://shopee.co.id/product', tiktok: 'https://vt.tiktok.com/aff' })
  })

  it('returns nulls when nothing is registered', () => {
    expect(effectiveProductLinks({ ...base, affiliateLinks: [] })).toEqual({ shopee: null, tiktok: null })
  })
})

describe('product_affiliate_links schema', () => {
  it('allows one link per platform per product and rejects duplicates', async () => {
    const db = await createTestDb()
    const accountId = nanoid()
    await db.insert(affiliateAccounts).values({ id: accountId, name: 'Rina', platform: 'shopee' })
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Yellow Dress',
      photoFilename: 'p.jpg',
      shopeeLink: 'https://shopee.co.id/product',
      picName: 'Budi',
    })
    await db.insert(productAffiliateLinks).values({
      id: nanoid(),
      productId,
      affiliateAccountId: accountId,
      platform: 'shopee',
      link: 'https://s.shopee.co.id/a',
    })
    await expect(
      db.insert(productAffiliateLinks).values({
        id: nanoid(),
        productId,
        affiliateAccountId: accountId,
        platform: 'shopee',
        link: 'https://s.shopee.co.id/b',
      }),
    ).rejects.toThrow()

    // Same product, different platform is allowed; another product is allowed too.
    const accountIdTiktok = nanoid()
    await db.insert(affiliateAccounts).values({ id: accountIdTiktok, name: 'Rina', platform: 'tiktok' })
    await db.insert(productAffiliateLinks).values({
      id: nanoid(),
      productId,
      affiliateAccountId: accountIdTiktok,
      platform: 'tiktok',
      link: 'https://vt.tiktok.com/a',
    })
    expect(await db.select().from(productAffiliateLinks)).toHaveLength(2)
  })

  it('deletes a member links when the affiliate account is deleted (cascade)', async () => {
    const db = await createTestDb()
    const accountId = nanoid()
    await db.insert(affiliateAccounts).values({ id: accountId, name: 'Default', platform: 'shopee' })
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Serum',
      photoFilename: 'p.jpg',
      shopeeLink: 'https://shopee.co.id/s',
      picName: 'Budi',
    })
    await db.insert(productAffiliateLinks).values({
      id: nanoid(),
      productId,
      affiliateAccountId: accountId,
      platform: 'shopee',
      link: 'https://s.shopee.co.id/x',
    })
    await db.delete(affiliateAccounts)
    expect(await db.select().from(productAffiliateLinks)).toHaveLength(0)
    expect((await db.select().from(products)).map((p) => p.id)).toEqual([productId])
  })
})
