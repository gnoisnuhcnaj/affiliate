import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { affiliateAccounts, productAffiliateLinks, products } from '@/db/schema'
import {
  createAffiliateAccount,
  deleteAffiliateAccount,
  listAffiliateAccounts,
  validateAffiliateAccount,
} from '@/lib/api-affiliate-accounts'

/**
 * Migration 0007 seeds the "LivouGroup Default" accounts into every fresh
 * database; tests that count rows start by clearing them.
 */
async function clearSeedData(db: Awaited<ReturnType<typeof createTestDb>>) {
  await db.delete(productAffiliateLinks)
  await db.delete(affiliateAccounts)
}

describe('validateAffiliateAccount', () => {
  it('requires a name and a known platform', () => {
    expect(validateAffiliateAccount({ name: '', platform: 'shopee' })).toBe('Nama wajib diisi')
    expect(validateAffiliateAccount({ name: 'Rina', platform: 'instagram' })).toBe('Platform harus shopee atau tiktok')
    expect(validateAffiliateAccount({ name: 'Rina', platform: 'shopee' })).toBeNull()
    expect(validateAffiliateAccount({ name: 'Rina', platform: 'tiktok' })).toBeNull()
  })
})

describe('createAffiliateAccount', () => {
  it('creates one row per program', async () => {
    const db = await createTestDb()
    await clearSeedData(db)
    const shopeeId = await createAffiliateAccount(db, { name: 'Rina', platform: 'shopee' })
    const tiktokId = await createAffiliateAccount(db, { name: 'Rina', platform: 'tiktok' })
    expect(shopeeId).toBeTruthy()
    expect(tiktokId).toBeTruthy()
    expect(shopeeId).not.toBe(tiktokId)
  })

  it('rejects a duplicate case-insensitively within the same program', async () => {
    const db = await createTestDb()
    await clearSeedData(db)
    await createAffiliateAccount(db, { name: 'Rina', platform: 'shopee' })
    expect(await createAffiliateAccount(db, { name: 'rina', platform: 'shopee' })).toBeNull()
    // Different program is still fine.
    expect(await createAffiliateAccount(db, { name: 'RINA', platform: 'tiktok' })).toBeTruthy()
  })
})

describe('deleteAffiliateAccount', () => {
  it('reports the cascaded product link count and removes only the account', async () => {
    const db = await createTestDb()
    await clearSeedData(db)
    const accountId = nanoid()
    await db.insert(affiliateAccounts).values({ id: accountId, name: 'Default', platform: 'shopee' })
    for (const i of [1, 2]) {
      const productId = nanoid()
      await db.insert(products).values({
        id: productId,
        brand: 'Livou',
        name: `Product ${i}`,
        photoFilename: `p${i}.jpg`,
        shopeeLink: '',
        picName: 'p',
      })
      await db.insert(productAffiliateLinks).values({
        id: nanoid(),
        productId,
        affiliateAccountId: accountId,
        platform: 'shopee',
        link: `https://s.shopee.co.id/${i}`,
      })
    }

    const deletedLinkCount = await deleteAffiliateAccount(db, accountId)
    expect(deletedLinkCount).toBe(2)
    expect(await db.select().from(affiliateAccounts)).toHaveLength(0)
    expect(await db.select().from(productAffiliateLinks)).toHaveLength(0)
    // Products themselves survive.
    expect(await db.select().from(products)).toHaveLength(2)
  })

  it('returns zero when the account has no links', async () => {
    const db = await createTestDb()
    const accountId = nanoid()
    await db.insert(affiliateAccounts).values({ id: accountId, name: 'Fresh', platform: 'tiktok' })
    expect(await deleteAffiliateAccount(db, accountId)).toBe(0)
  })
})

describe('listAffiliateAccounts', () => {
  it('lists newest first with link counts', async () => {
    const db = await createTestDb()
    await clearSeedData(db)
    const olderId = nanoid()
    const newerId = nanoid()
    await db.insert(affiliateAccounts).values([
      { id: olderId, name: 'Older', platform: 'shopee', createdAt: '2026-08-01T00:00:00.000Z' },
      { id: newerId, name: 'Newer', platform: 'tiktok', createdAt: '2026-08-02T00:00:00.000Z' },
    ])
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Serum',
      photoFilename: 'p.jpg',
      shopeeLink: '',
      picName: 'p',
    })
    await db.insert(productAffiliateLinks).values({
      id: nanoid(),
      productId,
      affiliateAccountId: newerId,
      platform: 'tiktok',
      link: 'https://vt.tiktok.com/x',
    })

    const list = await listAffiliateAccounts(db)
    expect(list.map((a) => a.name)).toEqual(['Newer', 'Older'])
    expect(list.find((a) => a.id === newerId)?.linkCount).toBe(1)
    expect(list.find((a) => a.id === olderId)?.linkCount).toBe(0)
  })
})
