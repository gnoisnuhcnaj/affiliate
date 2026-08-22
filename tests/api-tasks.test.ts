import { beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, collectionPhotos, collections, hunts, photos, postings, products, tasks } from '@/db/schema'
import { attachFailureScreenshot, failTask, fetchAndAssignTasks } from '@/lib/api-tasks'

beforeAll(() => {
  process.env.S3_PUBLIC_URL ??= 'https://r2.example.com'
})

type TestDb = Awaited<ReturnType<typeof createTestDb>>

async function seedBase(db: TestDb) {
  const collectionId = nanoid()
  await db.insert(collections).values({
    id: collectionId,
    name: 'Outfit A',
    captionTemplate: 'Nice! {link}',
  })
  const photoA = nanoid()
  const photoB = nanoid()
  await db.insert(photos).values([
    { id: photoB, filename: 'b.jpg', affiliateLink: 'https://shopee.ee/b', productName: 'White Blouse', brand: 'Livou' },
    { id: photoA, filename: 'a.jpg', affiliateLink: 'https://shopee.ee/a', productName: 'Yellow Dress', brand: 'Livou' },
  ])
  await db.insert(collectionPhotos).values([
    { collectionId, photoId: photoA, position: 0 },
    { collectionId, photoId: photoB, position: 1 },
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
    const db = await createTestDb()
    const { accountId, taskId } = await seedBase(db)

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(1)
    expect(result[0].taskId).toBe(taskId)
    expect(result[0].postUrl).toBe('https://threads.net/@x/post/1')
    expect(result[0].photos).toEqual([
      { url: 'https://r2.example.com/a.jpg', affiliateLink: 'https://shopee.ee/a', productName: 'Yellow Dress', brand: 'Livou' },
      { url: 'https://r2.example.com/b.jpg', affiliateLink: 'https://shopee.ee/b', productName: 'White Blouse', brand: 'Livou' },
    ])
    expect(result[0].affiliateLink).toBe('https://shopee.ee/a') // link foto pertama untuk caption
    expect(result[0].captionTemplate).toBe('Nice! {link}')
    expect(result[0].caption).toBe('Nice! https://shopee.ee/a') // pre-rendered, siap copy
    expect(result[0].accountUsername).toBe('agent.one')

    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task?.status).toBe('assigned')
    expect(task?.accountId).toBe(accountId)
  })

  it('prefers the product-linked shopee_link over the legacy affiliate_link in the payload', async () => {
    const db = await createTestDb()
    await seedBase(db)
    // Link photo a.jpg to a product: its snapshot shopee_link must win in the payload.
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Yellow Dress',
      photoFilename: 'p.jpg',
      shopeeLink: 'https://shopee.co.id/linked-a',
      picName: 'p',
    })
    await db.update(photos).set({ productId, shopeeLink: 'https://shopee.co.id/linked-a' }).where(eq(photos.filename, 'a.jpg'))

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(1)
    expect(result[0].photos[0].affiliateLink).toBe('https://shopee.co.id/linked-a')
    expect(result[0].affiliateLink).toBe('https://shopee.co.id/linked-a')
    // The unlinked photo keeps falling back to its legacy link.
    expect(result[0].photos[1].affiliateLink).toBe('https://shopee.ee/b')
    // The ready-to-copy caption uses the linked link too.
    expect(result[0].caption).toBe('Nice! https://shopee.co.id/linked-a')
  })

  it('renders the caption fresh on every fetch (template + link changes are picked up)', async () => {
    const db = await createTestDb()
    const { collectionId, taskId } = await seedBase(db)

    const first = await fetchAndAssignTasks(db, 5)
    expect(first[0].caption).toBe('Nice! https://shopee.ee/a')

    // Reset the task to pending, change the template, and fetch again.
    await db.update(tasks).set({ status: 'pending', accountId: null, assignedAt: null }).where(eq(tasks.id, taskId))
    await db.update(collections).set({ captionTemplate: 'Racun! {link}' }).where(eq(collections.id, collectionId))

    const second = await fetchAndAssignTasks(db, 5)
    expect(second).toHaveLength(1)
    expect(second[0].caption).toBe('Racun! https://shopee.ee/a')
  })

  it('skips assignment for a collection without photos (agent never gets an empty album)', async () => {
    const db = await createTestDb()
    const collectionId = nanoid()
    await db.insert(collections).values({ id: collectionId, name: 'Kosong', captionTemplate: 'Cek {link}' })
    await db.insert(photos).values({ id: nanoid(), filename: 'x.jpg', affiliateLink: 'https://shopee.ee/x' })
    // Photo exists but is NOT attached to the collection album.
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: 'agent.one' })
    const huntId = nanoid()
    await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
    const taskId = nanoid()
    await db.insert(tasks).values({ id: taskId, collectionId, huntId })

    const result = await fetchAndAssignTasks(db, 5)
    // The task stays pending and unassigned — posting a linkless comment would be worse.
    expect(result).toHaveLength(0)
    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task.status).toBe('pending')
    expect(task.accountId).toBeNull()
  })

  it('does not exceed the daily limit of an account', async () => {
    const db = await createTestDb()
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

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(0)
  })

  it('does not assign tasks whose collection is paused', async () => {
    const db = await createTestDb()
    const { collectionId, taskId } = await seedBase(db)
    await db.update(collections).set({ status: 'paused' }).where(eq(collections.id, collectionId))

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(0)

    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task?.status).toBe('pending')
  })

  it('does not assign tasks whose hunt is skipped', async () => {
    const db = await createTestDb()
    const { huntId, taskId } = await seedBase(db)
    await db.update(hunts).set({ status: 'skipped' }).where(eq(hunts.id, huntId))

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(0)

    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task?.status).toBe('pending')
  })

  it('skips paused accounts', async () => {
    const db = await createTestDb()
    await seedBase(db)
    await db.update(accounts).set({ status: 'paused' })

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(0)
  })

  it('recovers stale assigned tasks (>1h) back to the pool', async () => {
    const db = await createTestDb()
    const { taskId } = await seedBase(db)
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    await db.update(tasks).set({ status: 'assigned', assignedAt: twoHoursAgo, accountId: null })

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(1)
    expect(result[0].taskId).toBe(taskId)
  })

  it('respects the limit parameter', async () => {
    const db = await createTestDb()
    const { collectionId } = await seedBase(db)
    await db.update(accounts).set({ dailyLimit: 100 })
    for (let i = 0; i < 4; i++) {
      const huntId = nanoid()
      await db.insert(hunts).values({ id: huntId, postUrl: `https://threads.net/@x/post/extra-${i}`, authorUsername: 'x' })
      await db.insert(tasks).values({ id: nanoid(), collectionId, huntId })
    }

    const result = await fetchAndAssignTasks(db, 2)
    expect(result).toHaveLength(2)
  })
})

describe('attachFailureScreenshot', () => {
  async function seedAssigned(db: TestDb) {
    const seeded = await seedBase(db)
    await db.update(tasks).set({ status: 'assigned', accountId: seeded.accountId }).where(eq(tasks.id, seeded.taskId))
    return seeded
  }

  it('records the screenshot filename on an assigned task', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssigned(db)

    const ok = await attachFailureScreenshot(db, taskId, 'screenshot-abc.jpg')
    expect(ok).toBe(true)

    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task?.failureScreenshot).toBe('screenshot-abc.jpg')
    expect(task?.status).toBe('assigned') // attaching does not change status
  })

  it('rejects when the task is not assigned', async () => {
    const db = await createTestDb()
    const { taskId } = await seedBase(db) // still 'pending'

    const ok = await attachFailureScreenshot(db, taskId, 'screenshot-abc.jpg')
    expect(ok).toBe(false)
  })

  it('rejects unknown task', async () => {
    const db = await createTestDb()
    const ok = await attachFailureScreenshot(db, 'nope', 'screenshot-abc.jpg')
    expect(ok).toBe(false)
  })

  it('screenshot survives a subsequent failed report (blocker evidence for training)', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssigned(db)

    // Agent order: upload screenshot first, then report failed.
    expect(await attachFailureScreenshot(db, taskId, 'screenshot-abc.jpg')).toBe(true)
    expect(await failTask(db, taskId, 'rate limited')).toBe(true)

    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task?.status).toBe('failed')
    expect(task?.failureReason).toBe('rate limited')
    expect(task?.failureScreenshot).toBe('screenshot-abc.jpg')
  })
})
