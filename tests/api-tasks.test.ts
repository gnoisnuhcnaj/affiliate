import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, collections, hunts, photos, postings, tasks } from '@/db/schema'
import { fetchAndAssignTasks } from '@/lib/api-tasks'

type TestDb = ReturnType<typeof createTestDb>

async function seedBase(db: TestDb) {
  const collectionId = nanoid()
  await db.insert(collections).values({
    id: collectionId,
    name: 'Outfit A',
    captionTemplate: 'Nice! {link}',
    affiliateLink: 'https://example.com/aff',
  })
  await db.insert(photos).values([
    { id: nanoid(), collectionId, filename: 'b.jpg', position: 1 },
    { id: nanoid(), collectionId, filename: 'a.jpg', position: 0 },
  ])
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 2 })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, collectionId, huntId })
  return { collectionId, accountId, huntId, taskId }
}

describe('fetchAndAssignTasks', () => {
  it('assigns a pending task and returns full payload with photos in position order', async () => {
    const db = createTestDb()
    const { accountId, taskId } = await seedBase(db)

    const result = await fetchAndAssignTasks(db, 5, 'http://localhost:3000')
    expect(result).toHaveLength(1)
    expect(result[0].taskId).toBe(taskId)
    expect(result[0].postUrl).toBe('https://threads.net/@x/post/1')
    expect(result[0].photoUrls).toEqual([
      'http://localhost:3000/photos/a.jpg',
      'http://localhost:3000/photos/b.jpg',
    ])
    expect(result[0].accountUsername).toBe('agent.one')

    const task = await db.select().from(tasks).where(eq(tasks.id, taskId)).get()
    expect(task?.status).toBe('assigned')
    expect(task?.accountId).toBe(accountId)
  })

  it('does not exceed the daily limit of an account', async () => {
    const db = createTestDb()
    const { collectionId, accountId } = await seedBase(db)

    // 2 postings today already fill the limit (dailyLimit = 2).
    // Each posting needs its own done-task (postings.task_id is UNIQUE).
    const postedNow = new Date().toISOString()
    const fillerHunts = [nanoid(), nanoid()]
    await db.insert(hunts).values([
      { id: fillerHunts[0], postUrl: 'https://threads.net/@x/post/f1', authorUsername: 'x' },
      { id: fillerHunts[1], postUrl: 'https://threads.net/@x/post/f2', authorUsername: 'x' },
    ])
    const fillerTasks = [nanoid(), nanoid()]
    await db.insert(tasks).values([
      { id: fillerTasks[0], collectionId, huntId: fillerHunts[0], status: 'done' },
      { id: fillerTasks[1], collectionId, huntId: fillerHunts[1], status: 'done' },
    ])
    await db.insert(postings).values([
      { id: nanoid(), taskId: fillerTasks[0], collectionId, accountId, targetPostUrl: 'u1', commentPermalink: 'c1', captionUsed: 'x', postedAt: postedNow },
      { id: nanoid(), taskId: fillerTasks[1], collectionId, accountId, targetPostUrl: 'u2', commentPermalink: 'c2', captionUsed: 'x', postedAt: postedNow },
    ])

    const result = await fetchAndAssignTasks(db, 5, 'http://localhost:3000')
    expect(result).toHaveLength(0)
  })

  it('does not assign tasks whose collection is paused', async () => {
    const db = createTestDb()
    const { collectionId, taskId } = await seedBase(db)
    await db.update(collections).set({ status: 'paused' }).where(eq(collections.id, collectionId))

    const result = await fetchAndAssignTasks(db, 5, 'http://localhost:3000')
    expect(result).toHaveLength(0)

    const task = await db.select().from(tasks).where(eq(tasks.id, taskId)).get()
    expect(task?.status).toBe('pending')
  })

  it('does not assign tasks whose hunt is skipped', async () => {
    const db = createTestDb()
    const { huntId, taskId } = await seedBase(db)
    await db.update(hunts).set({ status: 'skipped' }).where(eq(hunts.id, huntId))

    const result = await fetchAndAssignTasks(db, 5, 'http://localhost:3000')
    expect(result).toHaveLength(0)

    const task = await db.select().from(tasks).where(eq(tasks.id, taskId)).get()
    expect(task?.status).toBe('pending')
  })

  it('skips paused accounts', async () => {
    const db = createTestDb()
    await seedBase(db)
    await db.update(accounts).set({ status: 'paused' })

    const result = await fetchAndAssignTasks(db, 5, 'http://localhost:3000')
    expect(result).toHaveLength(0)
  })

  it('recovers stale assigned tasks (>1h) back to the pool', async () => {
    const db = createTestDb()
    const { taskId } = await seedBase(db)
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    await db.update(tasks).set({ status: 'assigned', assignedAt: twoHoursAgo, accountId: null })

    const result = await fetchAndAssignTasks(db, 5, 'http://localhost:3000')
    expect(result).toHaveLength(1)
    expect(result[0].taskId).toBe(taskId)
  })

  it('respects the limit parameter', async () => {
    const db = createTestDb()
    const { collectionId, accountId } = await seedBase(db)
    await db.update(accounts).set({ dailyLimit: 100 })
    for (let i = 0; i < 4; i++) {
      const huntId = nanoid()
      await db.insert(hunts).values({ id: huntId, postUrl: `https://threads.net/@x/post/extra-${i}`, authorUsername: 'x' })
      await db.insert(tasks).values({ id: nanoid(), collectionId, huntId })
    }

    const result = await fetchAndAssignTasks(db, 2, 'http://localhost:3000')
    expect(result).toHaveLength(2)
  })
})
