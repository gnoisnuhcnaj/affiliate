import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { contents } from '@/db/schema'
import { createTag, updateTag, assignContentTags, listContentTagDetails } from '@/lib/api-tags'

describe('registered Content tags', () => {
  it('starts fresh without importing dummy labels and rolls back invalid replacements', async () => {
    const db = await createTestDb()
    await db.insert(contents).values({ id: 'c', filename: 'a.jpg', tags: ['Legacy dummy'] })
    expect((await listContentTagDetails(db)).size).toBe(0)
    const first = await createTag(db, { name: 'First', color: 'neutral' })
    const second = await createTag(db, { name: 'Second', color: 'info' })
    await assignContentTags(db, 'c', [second.id, first.id, second.id])
    expect((await listContentTagDetails(db)).get('c')?.map((tag) => tag.id)).toEqual([second.id, first.id])
    await expect(assignContentTags(db, 'c', ['missing'])).rejects.toThrow()
    expect((await listContentTagDetails(db)).get('c')?.map((tag) => tag.id)).toEqual([second.id, first.id])
    await expect(createTag(db, { name: 'Invalid', color: '#ffffff' })).rejects.toThrow(/Warna/)
    await expect(updateTag(db, first.id, { name: 'Changed', expectedRevision: 0 })).rejects.toThrow(/berubah/)
    expect((await db.select().from(contents))[0].tags).toEqual(['Legacy dummy'])
  })
  it('preserves identity across rename/color edits and refuses unregistered or newly archived assignments', async () => {
    const db = await createTestDb()
    await db.insert(contents).values([{ id: 'c', filename: 'a.jpg' }, { id: 'other', filename: 'b.jpg' }])
    const tag = await createTag(db, { name: ' Promo  Baru ', color: 'success' })
    expect(tag.name).toBe('Promo Baru')
    await expect(createTag(db, { name: 'promo baru', color: 'info' })).rejects.toThrow()
    await expect(assignContentTags(db, 'c', ['missing'])).rejects.toThrow()
    await assignContentTags(db, 'c', [tag.id])
    await updateTag(db, tag.id, { name: 'Promo', color: 'info', expectedRevision: tag.revision })
    expect((await listContentTagDetails(db)).get('c')?.[0]).toMatchObject({ id: tag.id, name: 'Promo', color: 'info' })
    await updateTag(db, tag.id, { archived: true, expectedRevision: 2 })
    await assignContentTags(db, 'c', [tag.id])
    await expect(assignContentTags(db, 'other', [tag.id])).rejects.toThrow(/arsip/)
    await assignContentTags(db, 'c', [])
    expect((await listContentTagDetails(db)).get('c')).toBeUndefined()
  })
})
