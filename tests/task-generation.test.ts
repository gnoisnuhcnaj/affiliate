import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { collections, hunts, tasks } from '@/db/schema'
import { generateTasks } from '@/lib/task-generation'

async function seedCollection(db: ReturnType<typeof createTestDb>, name: string, status = 'active') {
  const id = nanoid()
  await db.insert(collections).values({
    id,
    name,
    captionTemplate: 'Buy here: {link}',
    affiliateLink: 'https://example.com/aff',
    status,
  })
  return id
}

async function seedHunt(db: ReturnType<typeof createTestDb>, postUrl: string, status = 'new') {
  const id = nanoid()
  await db.insert(hunts).values({ id, postUrl, authorUsername: 'someone', status })
  return id
}

describe('generateTasks', () => {
  it('creates one task per new hunt without a task', async () => {
    const db = createTestDb()
    const colId = await seedCollection(db, 'Outfit A')
    await seedHunt(db, 'https://threads.net/@a/post/1')
    await seedHunt(db, 'https://threads.net/@b/post/2')

    const created = await generateTasks(db)
    expect(created).toBe(2)

    const all = await db.select().from(tasks)
    expect(all).toHaveLength(2)
    expect(all.every((t) => t.collectionId === colId)).toBe(true)
    expect(all.every((t) => t.status === 'pending')).toBe(true)
  })

  it('is idempotent — running twice does not duplicate', async () => {
    const db = createTestDb()
    await seedCollection(db, 'Outfit A')
    await seedHunt(db, 'https://threads.net/@a/post/1')

    await generateTasks(db)
    const created = await generateTasks(db)
    expect(created).toBe(0)
    expect(await db.select().from(tasks)).toHaveLength(1)
  })

  it('round-robins collections across hunts', async () => {
    const db = createTestDb()
    const colA = await seedCollection(db, 'Outfit A')
    const colB = await seedCollection(db, 'Outfit B')
    await seedHunt(db, 'https://threads.net/@a/post/1')
    await seedHunt(db, 'https://threads.net/@b/post/2')

    await generateTasks(db)
    const all = await db.select().from(tasks)
    const collectionIds = all.map((t) => t.collectionId).sort()
    expect(collectionIds).toEqual([colA, colB].sort())
  })

  it('skips paused collections', async () => {
    const db = createTestDb()
    const activeId = await seedCollection(db, 'Active', 'active')
    await seedCollection(db, 'Paused', 'paused')
    await seedHunt(db, 'https://threads.net/@a/post/1')

    await generateTasks(db)
    const all = await db.select().from(tasks)
    expect(all).toHaveLength(1)
    expect(all[0].collectionId).toBe(activeId)
  })

  it('creates nothing when there is no active collection', async () => {
    const db = createTestDb()
    await seedHunt(db, 'https://threads.net/@a/post/1')
    expect(await generateTasks(db)).toBe(0)
    expect(await db.select().from(tasks)).toHaveLength(0)
  })

  it('ignores hunts that are used or skipped', async () => {
    const db = createTestDb()
    await seedCollection(db, 'Outfit A')
    await seedHunt(db, 'https://threads.net/@a/post/1', 'used')
    await seedHunt(db, 'https://threads.net/@b/post/2', 'skipped')
    expect(await generateTasks(db)).toBe(0)
  })
})
