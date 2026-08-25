import { describe, expect, it } from 'vitest'
import { asc, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { collectionPhotos, collections, photoSlides, photos, productPhotos, products, socialAccounts, unggahans } from '@/db/schema'

describe('database schema', () => {
  it('insert & select collection with photos', async () => {
    const db = await createTestDb()
    const colId = nanoid()
    await db.insert(collections).values({
      id: colId,
      name: 'Yellow Butter Outfit',
      captionTemplate: 'Cute yellow outfit! Get it here: {link}',
    })
    const photoId = nanoid()
    await db.insert(photos).values({ id: photoId, filename: 'a.jpg', affiliateLink: 'https://shopee.ee/abc' })
    await db.insert(collectionPhotos).values({ collectionId: colId, photoId, position: 0 })

    const rows = await db.select().from(collections)
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe('active') // default applied

    const photoRows = await db.select().from(photos)
    expect(photoRows).toHaveLength(1)
  })

  it('supports the gallery model: affiliateLink, uploadedAt, multi-album join', async () => {
    const db = await createTestDb()
    const photoId = nanoid()
    await db.insert(photos).values({ id: photoId, filename: 'g.jpg', affiliateLink: 'https://shopee.ee/x' })
    const colA = nanoid()
    const colB = nanoid()
    await db.insert(collections).values([
      { id: colA, name: 'Album A', captionTemplate: 't' },
      { id: colB, name: 'Album B', captionTemplate: 't' },
    ])
    await db.insert(collectionPhotos).values([
      { collectionId: colA, photoId, position: 0 },
      { collectionId: colB, photoId, position: 0 },
    ])
    expect(await db.select().from(collectionPhotos)).toHaveLength(2)
    const photoRows = await db.select().from(photos)
    expect(photoRows[0].affiliateLink).toBe('https://shopee.ee/x')
    expect(photoRows[0].uploadedAt).toBeTruthy()
  })

  it('cascades album entries when a collection is deleted, keeping gallery photos', async () => {
    const db = await createTestDb()
    const colId = nanoid()
    const photoId = nanoid()
    await db.insert(collections).values({ id: colId, name: 'Album', captionTemplate: 't' })
    await db.insert(photos).values({ id: photoId, filename: 'g.jpg', affiliateLink: 'https://shopee.ee/x' })
    await db.insert(collectionPhotos).values({ collectionId: colId, photoId, position: 0 })

    await db.delete(collections).where(eq(collections.id, colId))

    expect(await db.select().from(collectionPhotos)).toHaveLength(0)
    expect(await db.select().from(photos)).toHaveLength(1) // gallery photo survives
  })

  it('photos carry product metadata (productName, brand, picName) with defaults', async () => {
    const db = await createTestDb()
    const photoId = nanoid()
    await db.insert(photos).values({ id: photoId, filename: 'm.jpg', affiliateLink: 'https://shopee.ee/m' })
    const row = (await db.select().from(photos).where(eq(photos.id, photoId)))[0]
    expect(row.productName).toBe('')
    expect(row.brand).toBe('')
    expect(row.picName).toBe('')

    await db
      .update(photos)
      .set({ productName: 'Yellow Dress', brand: 'Livou', picName: 'Andi' })
      .where(eq(photos.id, photoId))
    const updated = (await db.select().from(photos).where(eq(photos.id, photoId)))[0]
    expect(updated.productName).toBe('Yellow Dress')
    expect(updated.brand).toBe('Livou')
    expect(updated.picName).toBe('Andi')
  })
})

describe('products registry', () => {
  it('inserts with required fields; tiktokLink defaults to null, createdAt auto-filled', async () => {
    const db = await createTestDb()
    const id = nanoid()
    await db.insert(products).values({
      id,
      brand: 'Livou',
      name: 'Yellow Dress',
      photoFilename: 'p1.jpg',
      shopeeLink: 'https://shopee.co.id/livou/yellow-dress',
      picName: 'Andi',
    })
    const row = (await db.select().from(products).where(eq(products.id, id)))[0]
    expect(row.tiktokLink).toBeNull()
    expect(row.createdAt).toBeTruthy()
    expect(row.shopeeLink).toBe('https://shopee.co.id/livou/yellow-dress')
  })

  it('round-trips a product with tiktokLink set', async () => {
    const db = await createTestDb()
    const id = nanoid()
    await db.insert(products).values({
      id,
      brand: 'Livou',
      name: 'Canvas Tote',
      photoFilename: 'p2.webp',
      shopeeLink: 'https://shopee.co.id/livou/tote',
      tiktokLink: 'https://www.tiktok.com/shop/livou-tote',
      picName: 'Budi',
    })
    const row = (await db.select().from(products).where(eq(products.id, id)))[0]
    expect(row.tiktokLink).toBe('https://www.tiktok.com/shop/livou-tote')
    expect(row.picName).toBe('Budi')
  })
})

describe('photo ↔ product linkage', () => {
  it('defaults productId and both link snapshots to null', async () => {
    const db = await createTestDb()
    const photoId = nanoid()
    await db.insert(photos).values({ id: photoId, filename: 'x.jpg', affiliateLink: 'https://shopee.ee/old' })
    const row = (await db.select().from(photos).where(eq(photos.id, photoId)))[0]
    expect(row.productId).toBeNull()
    expect(row.shopeeLink).toBeNull()
    expect(row.tiktokLink).toBeNull()
  })

  it('stores a product link with copied link snapshots', async () => {
    const db = await createTestDb()
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Yellow Dress',
      photoFilename: 'p.jpg',
      shopeeLink: 'https://shopee.co.id/livou/dress',
      tiktokLink: 'https://www.tiktok.com/shop/livou-dress',
      picName: 'Andi',
    })
    const photoId = nanoid()
    await db.insert(photos).values({
      id: photoId,
      filename: 'x.jpg',
      affiliateLink: 'https://shopee.co.id/livou/dress',
      productId,
      shopeeLink: 'https://shopee.co.id/livou/dress',
      tiktokLink: 'https://www.tiktok.com/shop/livou-dress',
    })
    const row = (await db.select().from(photos).where(eq(photos.id, photoId)))[0]
    expect(row.productId).toBe(productId)
    expect(row.shopeeLink).toBe('https://shopee.co.id/livou/dress')
    expect(row.tiktokLink).toBe('https://www.tiktok.com/shop/livou-dress')
  })

  it('relinking a photo to another product updates the link snapshots', async () => {
    const db = await createTestDb()
    const productA = nanoid()
    const productB = nanoid()
    await db.insert(products).values([
      { id: productA, brand: 'Livou', name: 'A', photoFilename: 'a.jpg', shopeeLink: 'https://shopee.co.id/a', picName: 'p' },
      { id: productB, brand: 'Livou', name: 'B', photoFilename: 'b.jpg', shopeeLink: 'https://shopee.co.id/b', tiktokLink: 'https://www.tiktok.com/b', picName: 'p' },
    ])
    const photoId = nanoid()
    await db.insert(photos).values({
      id: photoId,
      filename: 'x.jpg',
      affiliateLink: 'https://shopee.co.id/a',
      productId: productA,
      shopeeLink: 'https://shopee.co.id/a',
    })

    await db
      .update(photos)
      .set({ productId: productB, shopeeLink: 'https://shopee.co.id/b', tiktokLink: 'https://www.tiktok.com/b' })
      .where(eq(photos.id, photoId))

    const row = (await db.select().from(photos).where(eq(photos.id, photoId)))[0]
    expect(row.productId).toBe(productB)
    expect(row.shopeeLink).toBe('https://shopee.co.id/b')
    expect(row.tiktokLink).toBe('https://www.tiktok.com/b')
  })

  it('rejects linking to a product that does not exist', async () => {
    const db = await createTestDb()
    await expect(
      db.insert(photos).values({ id: nanoid(), filename: 'x.jpg', affiliateLink: 'l', productId: 'no-such-product' }),
    ).rejects.toThrow()
  })
})

describe('product_photos (extra registration slides)', () => {
  it('stores ordered extra photos and selects them back by position', async () => {
    const db = await createTestDb()
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Yellow Dress',
      photoFilename: 'cover.jpg',
      shopeeLink: 'https://shopee.co.id/livou/dress',
      picName: 'Andi',
    })
    await db.insert(productPhotos).values([
      { id: nanoid(), productId, filename: 'slide-2.jpg', position: 1 },
      { id: nanoid(), productId, filename: 'slide-3.jpg', position: 2 },
      { id: nanoid(), productId, filename: 'slide-4.jpg', position: 3 },
    ])

    const rows = await db
      .select()
      .from(productPhotos)
      .where(eq(productPhotos.productId, productId))
      .orderBy(asc(productPhotos.position))
    expect(rows.map((r) => r.filename)).toEqual(['slide-2.jpg', 'slide-3.jpg', 'slide-4.jpg'])
    expect(rows[0].createdAt).toBeTruthy()
  })

  it('cascades when the product is deleted', async () => {
    const db = await createTestDb()
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Canvas Tote',
      photoFilename: 'cover.jpg',
      shopeeLink: 'https://shopee.co.id/livou/tote',
      picName: 'Budi',
    })
    await db.insert(productPhotos).values([
      { id: nanoid(), productId, filename: 'a.jpg', position: 1 },
      { id: nanoid(), productId, filename: 'b.jpg', position: 2 },
    ])

    await db.delete(products).where(eq(products.id, productId))

    expect(await db.select().from(productPhotos)).toHaveLength(0)
  })

  it('rejects rows whose product does not exist', async () => {
    const db = await createTestDb()
    await expect(
      db.insert(productPhotos).values({ id: nanoid(), productId: 'no-such-product', filename: 'x.jpg', position: 1 }),
    ).rejects.toThrow()
  })
})

describe('library model (jenis / photo_slides / unggahan re-point)', () => {
  it('defaults jenis to single_photo on plain photo inserts', async () => {
    const db = await createTestDb()
    const id = nanoid()
    await db.insert(photos).values({ id, filename: 'a.jpg', affiliateLink: 'l' })
    const row = (await db.select().from(photos).where(eq(photos.id, id)))[0]
    expect(row.jenis).toBe('single_photo')
    expect(row.judul).toBeNull()
    expect(row.videoFilename).toBeNull()
    expect(row.gdriveLink).toBeNull()
  })

  it('stores carousel slides 2..N ordered by position and cascades on photo delete', async () => {
    const db = await createTestDb()
    const photoId = nanoid()
    await db.insert(photos).values({
      id: photoId,
      filename: 'cover.jpg', // slide 1
      jenis: 'carousel',
      judul: 'Katalog Lengkap',
      affiliateLink: '',
    })
    await db.insert(photoSlides).values([
      { id: nanoid(), photoId, filename: 'slide-2.jpg', position: 2 },
      { id: nanoid(), photoId, filename: 'slide-3.jpg', position: 3 },
    ])

    const rows = await db
      .select()
      .from(photoSlides)
      .where(eq(photoSlides.photoId, photoId))
      .orderBy(asc(photoSlides.position))
    expect(rows.map((r) => r.filename)).toEqual(['slide-2.jpg', 'slide-3.jpg'])

    await db.delete(photos).where(eq(photos.id, photoId))
    expect(await db.select().from(photoSlides)).toHaveLength(0)
  })

  it('rejects slides whose photo does not exist', async () => {
    const db = await createTestDb()
    await expect(
      db.insert(photoSlides).values({ id: nanoid(), photoId: 'no-such-photo', filename: 'x.jpg', position: 2 }),
    ).rejects.toThrow()
  })

  it('refuses deleting a photo still referenced by an unggahan (restrict)', async () => {
    const db = await createTestDb()
    const accountId = nanoid()
    await db.insert(socialAccounts).values({ id: accountId, name: '@livou', platform: 'threads' })
    const photoId = nanoid()
    await db.insert(photos).values({
      id: photoId,
      filename: '', // reel
      jenis: 'reel',
      judul: 'Video Viral',
      videoFilename: 'reel.mp4',
      affiliateLink: '',
    })
    await db.insert(unggahans).values({
      id: nanoid(),
      photoId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://vt.tiktok.com/xyz',
      uploadedAt: '2026-08-06',
    })

    let refused = false
    try {
      await db.delete(photos).where(eq(photos.id, photoId))
    } catch {
      refused = true
    }
    expect(refused).toBe(true)

    await db.delete(unggahans)
    await db.delete(photos).where(eq(photos.id, photoId)) // now allowed
    expect(await db.select().from(photos)).toHaveLength(0)
  })

  it('rejects an unggahan pointing at a missing photo or social account', async () => {
    const db = await createTestDb()
    await expect(
      db.insert(unggahans).values({
        id: nanoid(),
        photoId: 'no-such-photo',
        platform: 'tiktok',
        socialAccountId: 'no-such-account',
        linkUpload: 'https://vt.tiktok.com/xyz',
        uploadedAt: '2026-08-06',
      }),
    ).rejects.toThrow()
  })
})
