import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { hunts, tasks } from '@/db/schema'
import { generateTasks } from '@/lib/task-generation'
import { seedContent, seedContentWithoutProducts, seedHunt, seedTask } from './helpers/seed-content'

describe('generateTasks', () => {
  it('creates one task per new hunt without a task', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    await seedHunt(db)
    await seedHunt(db, '2026-08-02T00:00:00.000Z')

    const created = await generateTasks(db)
    expect(created).toBe(2)

    const all = await db.select().from(tasks)
    expect(all).toHaveLength(2)
    expect(all.every((t) => t.contentId === contentId)).toBe(true)
    expect(all.every((t) => t.status === 'pending')).toBe(true)
  })

  it('is idempotent — running twice does not duplicate', async () => {
    const db = await createTestDb()
    await seedContent(db)
    await seedHunt(db)

    await generateTasks(db)
    expect(await generateTasks(db)).toBe(0)
    expect(await db.select().from(tasks)).toHaveLength(1)
  })

  it('round-robins Content across hunts', async () => {
    const db = await createTestDb()
    const contentA = await seedContent(db, { name: 'Serum', uploadedAt: '2026-08-01T00:00:00.000Z' })
    const contentB = await seedContent(db, { name: 'Tas', uploadedAt: '2026-08-02T00:00:00.000Z' })
    await seedHunt(db)
    await seedHunt(db, '2026-08-02T00:00:00.000Z')

    await generateTasks(db)
    const all = await db.select().from(tasks)
    const contentIds = all.map((t) => t.contentId).sort()
    expect(contentIds).toEqual([contentA, contentB].sort())
  })

  it('tasks carousel Content but never reel', async () => {
    const db = await createTestDb()
    const carousel = await seedContent(db, {
      jenis: 'carousel',
      slideFilenames: ['slide2.jpg'],
      uploadedAt: '2026-08-01T00:00:00.000Z',
    })
    const reel = await seedContent(db, { jenis: 'reel', uploadedAt: '2026-08-02T00:00:00.000Z' })
    await seedHunt(db)
    await seedHunt(db, '2026-08-02T00:00:00.000Z')

    await generateTasks(db)
    const contentIds = (await db.select().from(tasks)).map((t) => t.contentId)
    expect(contentIds).toHaveLength(2)
    expect(contentIds).toContain(carousel)
    expect(contentIds).not.toContain(reel)
  })

  it('skips Content without products — no affiliate link to post', async () => {
    const db = await createTestDb()
    await seedContentWithoutProducts(db)
    await seedHunt(db)

    expect(await generateTasks(db)).toBe(0)
    expect(await db.select().from(tasks)).toHaveLength(0)
  })

  it('creates nothing when there is no eligible Content', async () => {
    const db = await createTestDb()
    await seedHunt(db)
    expect(await generateTasks(db)).toBe(0)
    expect(await db.select().from(tasks)).toHaveLength(0)
  })

  it('ignores hunts that are used or skipped', async () => {
    const db = await createTestDb()
    await seedContent(db)
    const used = await seedHunt(db)
    const skipped = await seedHunt(db, '2026-08-02T00:00:00.000Z')
    await db.update(hunts).set({ status: 'used' }).where(eq(hunts.id, used))
    await db.update(hunts).set({ status: 'skipped' }).where(eq(hunts.id, skipped))

    expect(await generateTasks(db)).toBe(0)
  })

  it('continues round-robin rotation across calls (cursor seeded from existing task count)', async () => {
    const db = await createTestDb()
    const contentA = await seedContent(db, { uploadedAt: '2026-08-01T00:00:00.000Z' })
    const contentB = await seedContent(db, { name: 'Tas', uploadedAt: '2026-08-02T00:00:00.000Z' })

    // Pre-existing done task on contentA: the cursor must continue from 1,
    // so the next hunt gets contentB.
    const oldHuntId = await seedHunt(db, '2026-07-01T00:00:00.000Z')
    await db.update(hunts).set({ status: 'used' }).where(eq(hunts.id, oldHuntId))
    await seedTask(db, contentA, oldHuntId, { status: 'done' })

    const newHuntId = await seedHunt(db, '2026-08-05T00:00:00.000Z')
    const created = await generateTasks(db)

    expect(created).toBe(1)
    const newTask = (await db.select().from(tasks).where(eq(tasks.status, 'pending'))).at(0)
    expect(newTask?.contentId).toBe(contentB)
    expect(newTask?.huntId).toBe(newHuntId)
  })
})
