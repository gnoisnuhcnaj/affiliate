import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { collections, photos } from '@/db/schema'

describe('database schema', () => {
  it('insert & select collection with photos', async () => {
    const db = createTestDb()
    const colId = nanoid()
    await db.insert(collections).values({
      id: colId,
      name: 'Yellow Butter Outfit',
      captionTemplate: 'Cute yellow outfit! Get it here: {link}',
      affiliateLink: 'https://shopee.ee/abc',
    })
    await db.insert(photos).values({ id: nanoid(), collectionId: colId, filename: 'a.jpg', position: 0 })

    const rows = await db.select().from(collections)
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe('active') // default applied

    const photoRows = await db.select().from(photos)
    expect(photoRows).toHaveLength(1)
  })
})
