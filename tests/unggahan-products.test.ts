import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { photos, products, socialAccounts, unggahans } from '@/db/schema'
import { countUnggahanReferences } from '@/lib/api-products'
import { createUnggahan, listUnggahans, updateUnggahan, validateUnggahan, type UnggahanInput } from '@/lib/api-unggahan'

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedItem(db: Db): Promise<string> {
  const id = nanoid()
  await db.insert(photos).values({ id, filename: `pic-${id}.jpg`, affiliateLink: '' })
  return id
}

async function seedAccount(db: Db): Promise<string> {
  const id = nanoid()
  await db.insert(socialAccounts).values({ id, name: '@livou', platform: 'tiktok' })
  return id
}

async function seedProduct(db: Db, name: string, brand = 'Livou'): Promise<string> {
  const id = nanoid()
  await db.insert(products).values({
    id,
    brand,
    name,
    photoFilename: `prod-${id}.jpg`,
    shopeeLink: 'https://shopee.co.id/x',
    picName: 'Sinta',
  })
  return id
}

async function seedUnggahan(db: Db, over: Partial<UnggahanInput> = {}): Promise<string> {
  const itemId = await seedItem(db)
  const accountId = await seedAccount(db)
  return createUnggahan(db, {
    photoId: itemId,
    platform: 'tiktok',
    socialAccountId: accountId,
    linkUpload: 'https://www.tiktok.com/@livou/video/1',
    productIds: [],
    ...over,
  })
}

describe('validateUnggahan — product requirement', () => {
  it('rejects a payload without products', () => {
    expect(validateUnggahan({})).toBe('Pilih minimal satu produk')
  })

  it('rejects an empty product list', () => {
    expect(validateUnggahan({ productIds: [] })).toBe('Pilih minimal satu produk')
  })

  it('accepts at least one product (no error about products)', () => {
    const error = validateUnggahan({ productIds: ['p1'] })
    // Other required fields still fail, but the product check passed.
    expect(error).not.toBe('Pilih minimal satu produk')
  })
})

describe('unggahan ↔ produk relation', () => {
  it('persists selected products in order and lists them on the row', async () => {
    const db = await createTestDb()
    const p1 = await seedProduct(db, 'Serum A')
    const p2 = await seedProduct(db, 'Sunscreen B')
    const id = await seedUnggahan(db, { productIds: [p2, p1] })

    const rows = await listUnggahans(db)
    const row = rows.find((r) => r.id === id)!
    expect(row.products.map((p) => p.id)).toEqual([p2, p1])
    expect(row.products.map((p) => p.name)).toEqual(['Sunscreen B', 'Serum A'])
  })

  it('replaces the product selection on update', async () => {
    const db = await createTestDb()
    const p1 = await seedProduct(db, 'Serum A')
    const p3 = await seedProduct(db, 'Toner C', 'Glowya')
    const id = await seedUnggahan(db, { productIds: [p1] })

    await updateUnggahan(db, id, { productIds: [p3] })

    const row = (await listUnggahans(db)).find((r) => r.id === id)!
    expect(row.products.map((p) => p.id)).toEqual([p3])
  })

  it('collapses duplicate picks into one relation row', async () => {
    const db = await createTestDb()
    const p1 = await seedProduct(db, 'Serum A')
    const id = await seedUnggahan(db, { productIds: [p1, p1] })

    expect(await countUnggahanReferences(db, p1)).toBe(1)
    const row = (await listUnggahans(db)).find((r) => r.id === id)!
    expect(row.products).toHaveLength(1)
  })

  it('keeps rows without products listed as an empty selection (legacy)', async () => {
    const db = await createTestDb()
    const id = nanoid()
    await db.insert(photos).values({ id: nanoid(), filename: 'x.jpg', affiliateLink: '' })
    await db.insert(socialAccounts).values({ id: nanoid(), name: '@x', platform: 'tiktok' })
    await db.insert(unggahans).values({
      id,
      photoId: (await db.select().from(photos))[0].id,
      platform: 'tiktok',
      socialAccountId: (await db.select().from(socialAccounts))[0].id,
      linkUpload: 'https://www.tiktok.com/@livou/video/2',
      uploadedAt: '2026-08-20',
    })

    const row = (await listUnggahans(db)).find((r) => r.id === id)!
    expect(row.products).toEqual([])
  })
})

describe('product deletion guard against unggahan references', () => {
  it('counts unggahan references for a product', async () => {
    const db = await createTestDb()
    const productId = await seedProduct(db, 'Serum A')
    await seedUnggahan(db, { productIds: [productId] })

    expect(await countUnggahanReferences(db, productId)).toBe(1)
    expect(await countUnggahanReferences(db, nanoid())).toBe(0)
  })
})
