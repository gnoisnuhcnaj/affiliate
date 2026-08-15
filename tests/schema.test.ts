import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { collectionPhotos, collections, photos } from '@/db/schema'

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
