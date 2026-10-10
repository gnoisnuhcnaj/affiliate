import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { accounts, contents, products, unggahans, unggahanCartProducts } from '@/db/schema'
import { createUnggahan, getUnggahanProductIds, UnggahanDuplicateError, updateUnggahan } from '@/lib/api-unggahan'

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedContent(db: Db): Promise<string> {
  const id = nanoid()
  await db.insert(contents).values({ id, filename: `pic-${id}.jpg` })
  return id
}

async function seedProduct(db: Db, name: string): Promise<string> {
  const id = nanoid()
  await db.insert(products).values({
    id,
    brand: 'Livou',
    name,
    photoFilename: `p-${id}.jpg`,
    shopeeLink: 'https://shopee.ee/x',
    tiktokLink: null,
    picName: 'staff',
  })
  return id
}

async function seedAccount(db: Db, platform = 'tiktok'): Promise<string> {
  const id = nanoid()
  await db.insert(accounts).values({ id, platform, username: 'janjushop' })
  return id
}

/** One TikTok publication marketing `productIds`, ready for a cart edit. */
async function seedUnggahan(db: Db, productIds: string[]): Promise<string> {
  const contentId = await seedContent(db)
  return createUnggahan(db, {
    contentId,
    platform: 'tiktok',
    socialAccountId: await seedAccount(db),
    linkUpload: 'https://tiktok.com/@janjushop/video/1',
    uploadedAt: '2026-09-20T10:00',
    productIds,
  })
}

/**
 * `seedUnggahan` twice on one db — the shape the duplicate rule has to judge.
 * Both share ONE Akun: seeding a second would hit the accounts' unique
 * username first and fail for a reason that has nothing to do with the rule.
 */
async function seedTwice(db: Db, productIds: string[]): Promise<string[]> {
  const accountId = await seedAccount(db)
  const ids: string[] = []
  for (const link of ['https://tiktok.com/@janjushop/video/1', 'https://tiktok.com/@janjushop/video/2']) {
    const contentId = await seedContent(db)
    ids.push(
      await createUnggahan(db, {
        contentId,
        platform: 'tiktok',
        socialAccountId: accountId,
        linkUpload: link,
        uploadedAt: '2026-09-20T10:00',
        productIds,
      }),
    )
  }
  return ids
}

const ticksFor = async (db: Db, unggahanId: string) =>
  (await db.select().from(unggahanCartProducts).where(eq(unggahanCartProducts.unggahanId, unggahanId))).map(
    (r) => r.productId,
  )

/**
 * One Content × one platform = one Unggahan (2026-09-30).
 *
 * The refusal lives inside `createUnggahan` because it has five callers; these
 * tests hold that single gate to the same rule from both directions.
 */
describe('one Unggahan per Content × platform', () => {
  it('refuses a second Unggahan on the same platform', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db)
    const base = { contentId, platform: 'tiktok', socialAccountId: accountId, uploadedAt: '2026-09-20T10:00', productIds: [a] }
    await createUnggahan(db, { ...base, linkUpload: 'https://tiktok.com/@a/video/1' })

    await expect(
      createUnggahan(db, { ...base, linkUpload: 'https://tiktok.com/@a/video/2' }),
    ).rejects.toThrow(UnggahanDuplicateError)
  })

  it('refuses it even with a different Akun and link', async () => {
    // The pair identifies the publication, so neither the account nor the URL
    // is what makes a second row a duplicate.
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const contentId = await seedContent(db)
    await createUnggahan(db, {
      contentId,
      platform: 'tiktok',
      socialAccountId: await seedAccount(db),
      linkUpload: 'https://tiktok.com/@a/video/1',
      uploadedAt: '2026-09-20T10:00',
      productIds: [a],
    })

    await expect(
      createUnggahan(db, {
        contentId,
        platform: 'tiktok',
        socialAccountId: await seedAccount(db, 'livoudummy'),
        linkUpload: 'https://tiktok.com/@b/video/2',
        uploadedAt: '2026-09-21T10:00',
        productIds: [a],
      }),
    ).rejects.toThrow(UnggahanDuplicateError)
  })

  it('allows a second Unggahan on a DIFFERENT platform for the same Content', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const contentId = await seedContent(db)
    await createUnggahan(db, {
      contentId,
      platform: 'tiktok',
      socialAccountId: await seedAccount(db),
      linkUpload: 'https://tiktok.com/@a/video/1',
      uploadedAt: '2026-09-20T10:00',
      productIds: [a],
    })

    const id = await createUnggahan(db, {
      contentId,
      platform: 'threads',
      socialAccountId: await seedAccount(db, 'threads'),
      linkUpload: 'https://threads.net/@a/post/1',
      uploadedAt: '2026-09-20T10:00',
      productIds: [a],
    })

    expect(id).toBeTruthy()
  })

  it('allows the same platform for a DIFFERENT Content', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    await seedTwice(db, [a])

    const rows = await db.select().from(unggahans)
    expect(rows).toHaveLength(2)
  })

  it('leaves the first row untouched when a second is refused', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db)
    const base = { contentId, platform: 'tiktok', socialAccountId: accountId, uploadedAt: '2026-09-20T10:00', productIds: [a] }
    const first = await createUnggahan(db, { ...base, linkUpload: 'https://tiktok.com/@a/video/1' })

    await expect(
      createUnggahan(db, { ...base, linkUpload: 'https://tiktok.com/@a/video/2' }),
    ).rejects.toThrow()

    const rows = await db.select().from(unggahans)
    expect(rows).toHaveLength(1)
    expect(rows[0].id).toBe(first)
  })

  it('says the second row is a correction, so the message points at Edit', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db)
    const base = { contentId, platform: 'tiktok', socialAccountId: accountId, uploadedAt: '2026-09-20T10:00', productIds: [a] }
    await createUnggahan(db, { ...base, linkUpload: 'https://tiktok.com/@a/video/1' })

    await expect(
      createUnggahan(db, { ...base, linkUpload: 'https://tiktok.com/@a/video/2' }),
    ).rejects.toThrow(/edit barisnya/i)
  })
})

describe('cart ticks on an Unggahan', () => {
  it('stores the ticked products on create', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const b = await seedProduct(db, 'Krim')
    const unggahanId = await seedUnggahan(db, [a, b])

    await updateUnggahan(db, unggahanId, { cartProductIds: [a] })

    expect((await ticksFor(db, unggahanId)).sort()).toEqual([a])
  })

  /**
   * The property the whole feature rests on. A PATCH that says nothing about
   * the cart must not touch it — otherwise editing a caption would silently
   * wipe a cart that took a week to fill.
   */
  it('leaves ticks alone when a patch omits the field', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const b = await seedProduct(db, 'Krim')
    const unggahanId = await seedUnggahan(db, [a, b])
    await updateUnggahan(db, unggahanId, { cartProductIds: [a, b] })

    await updateUnggahan(db, unggahanId, { notes: 'cuma ganti catatan' })

    expect((await ticksFor(db, unggahanId)).sort()).toEqual([a, b].sort())
  })

  it('replaces rather than merges, so unticking actually removes', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const b = await seedProduct(db, 'Krim')
    const unggahanId = await seedUnggahan(db, [a, b])
    await updateUnggahan(db, unggahanId, { cartProductIds: [a, b] })

    await updateUnggahan(db, unggahanId, { cartProductIds: [a] })

    expect(await ticksFor(db, unggahanId)).toEqual([a])
  })

  it('records an empty list as a real answer, clearing every tick', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const unggahanId = await seedUnggahan(db, [a])
    await updateUnggahan(db, unggahanId, { cartProductIds: [a] })

    await updateUnggahan(db, unggahanId, { cartProductIds: [] })

    expect(await ticksFor(db, unggahanId)).toEqual([])
  })

  it('de-dupes a repeated id', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const unggahanId = await seedUnggahan(db, [a])

    await updateUnggahan(db, unggahanId, { cartProductIds: [a, a] })

    expect(await ticksFor(db, unggahanId)).toEqual([a])
  })

  /** Deleting the publication takes its cart with it, as with its products. */
  it('removes ticks when the publication is deleted', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const unggahanId = await seedUnggahan(db, [a])
    await updateUnggahan(db, unggahanId, { cartProductIds: [a] })

    await db.delete(unggahans).where(eq(unggahans.id, unggahanId))

    expect(await ticksFor(db, unggahanId)).toEqual([])
  })

  it('keeps the marketed product list untouched by a cart edit', async () => {
    const db = await createTestDb()
    const a = await seedProduct(db, 'Serum')
    const b = await seedProduct(db, 'Krim')
    const unggahanId = await seedUnggahan(db, [a, b])

    await updateUnggahan(db, unggahanId, { cartProductIds: [a] })

    expect((await getUnggahanProductIds(db, unggahanId)).sort()).toEqual([a, b].sort())
  })
})
