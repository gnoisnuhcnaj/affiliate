import { beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import {
  accounts,
  collectionContents,
  collections,
  hunts,
  contentProducts,
  contents,
  postings,
  productAffiliateLinks,
  products,
  tasks,
} from '@/db/schema'
import { attachFailureScreenshot, failTask, fetchAndAssignTasks } from '@/lib/api-tasks'

beforeAll(() => {
  process.env.S3_PUBLIC_URL ??= 'https://r2.example.com'
})

type TestDb = Awaited<ReturnType<typeof createTestDb>>

interface LinkOptions {
  name?: string
  brand?: string
  /** Registry catalog links — the LIVE source (ADR-0003). */
  shopeeLink: string
  tiktokLink?: string | null
  /** Snapshot override for the join row; defaults to the registry links. */
  snapshotShopee?: string
  snapshotTiktok?: string | null
}

/**
 * Registers a product and links it to a photo as its PRIMARY featured row
 * (position 1, ADR-0008), snapshotting identity + links at link time.
 */
async function seedPrimaryProduct(db: TestDb, contentId: string, opts: LinkOptions): Promise<string> {
  const productId = nanoid()
  const name = opts.name ?? 'Yellow Dress'
  const brand = opts.brand ?? 'Livou'
  const snapshotShopee = opts.snapshotShopee ?? opts.shopeeLink
  const snapshotTiktok = opts.snapshotTiktok !== undefined ? opts.snapshotTiktok : (opts.tiktokLink ?? null)
  await db.insert(products).values({
    id: productId,
    brand,
    name,
    photoFilename: 'p.jpg',
    shopeeLink: opts.shopeeLink,
    tiktokLink: opts.tiktokLink ?? null,
    picName: 'p',
  })
  await db.insert(contentProducts).values({
    id: nanoid(),
    contentId,
    productId,
    productName: name,
    brand,
    shopeeLink: snapshotShopee,
    tiktokLink: snapshotTiktok,
    affiliateLink: snapshotShopee,
  })
  return productId
}

/** Swaps which product is a photo's primary (tests that override seedBase). */
async function relinkPrimary(db: TestDb, contentId: string, opts: LinkOptions): Promise<string> {
  await db.delete(contentProducts).where(eq(contentProducts.contentId, contentId))
  return seedPrimaryProduct(db, contentId, opts)
}

async function seedBase(db: TestDb) {
  const collectionId = nanoid()
  await db.insert(collections).values({
    id: collectionId,
    name: 'Outfit A',
    captionTemplate: 'Nice! {link}',
  })
  const photoA = nanoid()
  const photoB = nanoid()
  await db.insert(contents).values([
    { id: photoB, filename: 'b.jpg' },
    { id: photoA, filename: 'a.jpg' },
  ])
  await seedPrimaryProduct(db, photoB, { name: 'White Blouse', shopeeLink: 'https://shopee.ee/b' })
  await seedPrimaryProduct(db, photoA, { name: 'Yellow Dress', shopeeLink: 'https://shopee.ee/a' })
  await db.insert(collectionContents).values([
    { collectionId, contentId: photoA, position: 0 },
    { collectionId, contentId: photoB, position: 1 },
  ])
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 2 })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, collectionId, huntId })
  return { collectionId, accountId, huntId, taskId, photoA, photoB }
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
      { url: 'https://r2.example.com/a.jpg', affiliateLink: 'https://shopee.ee/a', tiktokAffiliateLink: null, productName: 'Yellow Dress', brand: 'Livou' },
      { url: 'https://r2.example.com/b.jpg', affiliateLink: 'https://shopee.ee/b', tiktokAffiliateLink: null, productName: 'White Blouse', brand: 'Livou' },
    ])
    expect(result[0].affiliateLink).toBe('https://shopee.ee/a') // link foto pertama untuk caption
    expect(result[0].captionTemplate).toBe('Nice! {link}')
    expect(result[0].caption).toBe('Nice! https://shopee.ee/a') // pre-rendered, siap copy
    expect(result[0].accountUsername).toBe('agent.one')

    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task?.status).toBe('assigned')
    expect(task?.accountId).toBe(accountId)
  })

  it('prefers the live product links over stale join-row snapshots (ADR-0003)', async () => {
    const db = await createTestDb()
    const { photoA } = await seedBase(db)
    // Photo a.jpg's primary product now has DIRECT catalog links; the
    // affiliate link lives in product_affiliate_links.
    const accountIdShopee = nanoid()
    const accountIdTiktok = nanoid()
    await db.insert(accounts).values([
      { id: accountIdShopee, username: 'Rina', platform: 'shopee' },
      { id: accountIdTiktok, username: 'Rina', platform: 'tiktok' },
    ])
    const productId = await relinkPrimary(db, photoA, {
      shopeeLink: 'https://shopee.co.id/direct-a',
      tiktokLink: 'https://www.tiktok.com/shop/direct-a',
      // Stale snapshot from link time — must NOT win anymore.
      snapshotShopee: 'https://stale.example/old',
      snapshotTiktok: 'https://stale.example/tiktok-old',
    })
    await db.insert(productAffiliateLinks).values([
      { id: nanoid(), productId, affiliateAccountId: accountIdShopee, platform: 'shopee', link: 'https://s.shopee.co.id/aff-a' },
      { id: nanoid(), productId, affiliateAccountId: accountIdTiktok, platform: 'tiktok', link: 'https://vt.tiktok.com/aff-a' },
    ])

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(1)
    expect(result[0].photos[0]).toEqual({
      url: 'https://r2.example.com/a.jpg',
      affiliateLink: 'https://s.shopee.co.id/aff-a',
      tiktokAffiliateLink: 'https://vt.tiktok.com/aff-a',
      productName: 'Yellow Dress',
      brand: 'Livou',
    })
    expect(result[0].affiliateLink).toBe('https://s.shopee.co.id/aff-a')
    expect(result[0].caption).toBe('Nice! https://s.shopee.co.id/aff-a')
    // The other photo keeps falling back to its snapshot, no TikTok.
    expect(result[0].photos[1]).toEqual({
      url: 'https://r2.example.com/b.jpg',
      affiliateLink: 'https://shopee.ee/b',
      tiktokAffiliateLink: null,
      productName: 'White Blouse',
      brand: 'Livou',
    })
  })

  it('falls back to direct catalog links when no affiliate link is registered', async () => {
    const db = await createTestDb()
    const { photoA } = await seedBase(db)
    await relinkPrimary(db, photoA, {
      name: 'Serum',
      shopeeLink: 'https://shopee.co.id/direct-s',
      tiktokLink: null,
    })

    const result = await fetchAndAssignTasks(db, 5)
    expect(result[0].photos[0].affiliateLink).toBe('https://shopee.co.id/direct-s')
    expect(result[0].photos[0].tiktokAffiliateLink).toBeNull()
  })

  it('picks up an affiliate link change live on the next fetch (no relink)', async () => {
    const db = await createTestDb()
    const { photoA } = await seedBase(db)
    const accountIdShopee = nanoid()
    await db.insert(accounts).values({ id: accountIdShopee, username: 'Default', platform: 'shopee' })
    const productId = await relinkPrimary(db, photoA, {
      name: 'Dress',
      shopeeLink: '',
    })
    const linkId = nanoid()
    await db.insert(productAffiliateLinks).values({
      id: linkId,
      productId,
      affiliateAccountId: accountIdShopee,
      platform: 'shopee',
      link: 'https://s.shopee.co.id/v1',
    })
    const taskId = (await db.select().from(tasks))[0].id

    const first = await fetchAndAssignTasks(db, 5)
    expect(first[0].photos[0].affiliateLink).toBe('https://s.shopee.co.id/v1')

    // The old affiliate link died: overwrite it (unique per platform), reset task, refetch.
    await db.update(productAffiliateLinks).set({ link: 'https://s.shopee.co.id/v2' }).where(eq(productAffiliateLinks.id, linkId))
    await db.update(tasks).set({ status: 'pending', accountId: null, assignedAt: null }).where(eq(tasks.id, taskId))

    const second = await fetchAndAssignTasks(db, 5)
    expect(second[0].photos[0].affiliateLink).toBe('https://s.shopee.co.id/v2')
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

  it('skips assignment for a collection without contents (agent never gets an empty album)', async () => {
    const db = await createTestDb()
    const collectionId = nanoid()
    await db.insert(collections).values({ id: collectionId, name: 'Kosong', captionTemplate: 'Cek {link}' })
    await db.insert(contents).values({ id: nanoid(), filename: 'x.jpg' })
    // Photo exists but is NOT attached to the collection album.
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 50 })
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

  it('excludes carousel/reel items from the payload of a mixed collection', async () => {
    const db = await createTestDb()
    const { collectionId, taskId } = await seedBase(db)
    // Attach a reel to the same album: it must never reach the agent payload.
    const reelId = nanoid()
    await db.insert(contents).values({
      id: reelId,
      filename: '',
      jenis: 'reel',
      judul: 'Video Promo',
      videoFilename: 'promo.mp4',
    })
    await db.insert(collectionContents).values({ collectionId, contentId: reelId, position: 2 })

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(1)
    expect(result[0].taskId).toBe(taskId)
    // Only the single contents ride along — the reel is filtered out.
    expect(result[0].photos.map((p) => p.url)).toEqual([
      'https://r2.example.com/a.jpg',
      'https://r2.example.com/b.jpg',
    ])
  })

  it('does not assign tasks whose collection holds only carousel/reel items', async () => {
    const db = await createTestDb()
    const collectionId = nanoid()
    await db.insert(collections).values({ id: collectionId, name: 'Reels Only', captionTemplate: 'Cek {link}' })
    const carouselCover = nanoid()
    await db.insert(contents).values({
      id: carouselCover,
      filename: 'cover.jpg',
      jenis: 'carousel',
      judul: 'Katalog',
    })
    await db.insert(collectionContents).values({ collectionId, contentId: carouselCover, position: 0 })
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 50 })
    const huntId = nanoid()
    await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
    const taskId = nanoid()
    await db.insert(tasks).values({ id: taskId, collectionId, huntId })

    const result = await fetchAndAssignTasks(db, 5)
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

describe('fetchAndAssignTasks — registry marker (ADR-0009)', () => {
  it('never assigns an active account without dailyLimit (non-commenting account)', async () => {
    const db = await createTestDb()
    const base = await seedBase(db)
    // The seeded agent gets its dailyLimit removed: it stops being an Akun
    // Threads commenting identity, so nothing may be assigned to it.
    await db.update(accounts).set({ dailyLimit: null }).where(eq(accounts.id, base.accountId))

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(0)
    const task = (await db.select().from(tasks).where(eq(tasks.id, base.taskId)))[0]
    expect(task?.status).toBe('pending')
    expect(task?.accountId).toBeNull()
  })
})
