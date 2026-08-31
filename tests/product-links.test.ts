import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, productAffiliateLinks, products } from '@/db/schema'
import { effectiveProductLinks } from '@/lib/products'
import { affiliateLinksByProduct } from '@/lib/api-products'
import { platformLinkError } from '@/lib/products'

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
    await db.insert(accounts).values({ id: accountId, username: 'Rina', platform: 'shopee' })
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
    await db.insert(accounts).values({ id: accountIdTiktok, username: 'Rina', platform: 'tiktok' })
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
    await db.insert(accounts).values({ id: accountId, username: 'Default', platform: 'shopee' })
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
    await db.delete(accounts)
    expect(await db.select().from(productAffiliateLinks)).toHaveLength(0)
    expect((await db.select().from(products)).map((p) => p.id)).toEqual([productId])
  })
})

describe('affiliateLinksByProduct', () => {
  type Db = Awaited<ReturnType<typeof createTestDb>>

  /** Seed one product plus one affiliate Akun, returning their ids. */
  async function seedProductWithAccount(
    db: Db,
    productName: string,
    accountUsername: string,
    platform: 'shopee' | 'tiktok',
  ) {
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: accountUsername, platform })
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: productName,
      photoFilename: 'p.jpg',
      shopeeLink: 'https://shopee.co.id/product',
      picName: 'Budi',
    })
    return { accountId, productId }
  }

  it('returns the affiliate link together with the Akun that owns it', async () => {
    const db = await createTestDb()
    const { accountId, productId } = await seedProductWithAccount(db, 'Dress', 'Rina', 'shopee')
    await db.insert(productAffiliateLinks).values({
      id: nanoid(),
      productId,
      affiliateAccountId: accountId,
      platform: 'shopee',
      link: 'https://s.shopee.co.id/a',
    })

    const byProduct = await affiliateLinksByProduct(db, [productId])
    expect(byProduct.get(productId)).toEqual({
      shopee: { link: 'https://s.shopee.co.id/a', accountName: 'Rina' },
    })
  })

  it('groups both platforms under one product', async () => {
    const db = await createTestDb()
    const shopee = await seedProductWithAccount(db, 'Dress', 'Rina Shopee', 'shopee')
    const tiktok = await seedProductWithAccount(db, 'Dress', 'Rina TikTok', 'tiktok')
    for (const [row, platform, link] of [
      [shopee, 'shopee', 'https://s.shopee.co.id/a'],
      [tiktok, 'tiktok', 'https://vt.tiktok.com/a'],
    ] as const) {
      await db.insert(productAffiliateLinks).values({
        id: nanoid(),
        productId: shopee.productId,
        affiliateAccountId: row.accountId,
        platform,
        link,
      })
    }

    const byProduct = await affiliateLinksByProduct(db, [shopee.productId])
    expect(byProduct.get(shopee.productId)).toEqual({
      shopee: { link: 'https://s.shopee.co.id/a', accountName: 'Rina Shopee' },
      tiktok: { link: 'https://vt.tiktok.com/a', accountName: 'Rina TikTok' },
    })
  })

  it('omits a product that still has no affiliate link', async () => {
    const db = await createTestDb()
    const { productId } = await seedProductWithAccount(db, 'Dress', 'Rina', 'shopee')
    // No row in product_affiliate_links: the product is still on its direct
    // catalog link, which is NOT an affiliate link.
    const byProduct = await affiliateLinksByProduct(db, [productId])
    expect(byProduct.has(productId)).toBe(false)
  })

  it('returns an empty map for an empty id list without querying', async () => {
    const db = await createTestDb()
    expect(await affiliateLinksByProduct(db, [])).toEqual(new Map())
  })
})

describe('platformLinkError', () => {
  it('accepts every Shopee domain variant', () => {
    // The rule is a substring check by design — no host allowlist, so a country
    // domain we have never seen still works.
    for (const link of [
      'https://shopee.co.id/product/1',
      'https://shopee.id/product/1',
      'shopee.com/alunatop',
      'https://s.shopee.co.id/xyz',
    ]) {
      expect(platformLinkError('shopee', link)).toBeNull()
    }
  })

  it('accepts Shopee short links, which carry no readable marker', () => {
    // shp.ee is Shopee's shortener: without this allowance a legitimate link
    // would be rejected as "not a Shopee link".
    expect(platformLinkError('shopee', 'https://shp.ee/abc')).toBeNull()
  })

  it('accepts TikTok links and the Tokopedia domain used by TikTok Shop', () => {
    for (const link of [
      'https://www.tiktok.com/@a/video/1',
      'https://vt.tiktok.com/ZSabc/',
      'https://tokopedia.com/p/1',
    ]) {
      expect(platformLinkError('tiktok', link)).toBeNull()
    }
  })

  it('rejects a link that clearly belongs to the other platform', () => {
    expect(platformLinkError('shopee', 'https://tokopedia.com/xyz')).toMatch(/shopee/i)
    expect(platformLinkError('tiktok', 'https://shopee.co.id/product/1')).toMatch(/tiktok/i)
  })

  it('is case-insensitive', () => {
    expect(platformLinkError('shopee', 'HTTPS://SHOPEE.CO.ID/x')).toBeNull()
    expect(platformLinkError('tiktok', 'https://TikTok.com/@a')).toBeNull()
  })

  it('leaves blank input to the caller — required/optional is not its concern', () => {
    // TikTok links are optional, so blank must not produce an error here.
    expect(platformLinkError('shopee', '')).toBeNull()
    expect(platformLinkError('tiktok', '')).toBeNull()
    expect(platformLinkError('tiktok', '   ')).toBeNull()
  })
})
