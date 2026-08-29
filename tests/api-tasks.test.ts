import { beforeAll, describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import {
  accounts,
  hunts,
  contentProducts,
  contentSlides,
  contents,
  postings,
  productAffiliateLinks,
  products,
  tasks,
} from '@/db/schema'
import { attachFailureScreenshot, failTask, fetchAndAssignTasks } from '@/lib/api-tasks'
import { setCaptionTemplate } from '@/lib/settings'
import { seedContent, seedContentWithoutProducts } from './helpers/seed-content'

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

/**
 * Adds a SECONDARY product to a Content at the given position (ADR-0008).
 * Used for carousel slides, where slide N maps to product N.
 */
async function seedSecondaryProduct(db: TestDb, contentId: string, opts: LinkOptions): Promise<string> {
  const productId = nanoid()
  const name = opts.name ?? 'White Blouse'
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
    position: 2,
    productName: name,
    brand,
    shopeeLink: snapshotShopee,
    tiktokLink: snapshotTiktok,
    affiliateLink: snapshotShopee,
  })
  return productId
}

/** Swaps which product is a Content's primary (tests that override seedBase). */
async function relinkPrimary(db: TestDb, contentId: string, opts: LinkOptions): Promise<string> {
  // Only the position-1 row is replaced — secondary products stay put.
  await db
    .delete(contentProducts)
    .where(and(eq(contentProducts.contentId, contentId), eq(contentProducts.position, 1)))
  return seedPrimaryProduct(db, contentId, opts)
}

/**
 * One carousel Content (cover a.jpg + slide b.jpg) with two products — cover
 * carries the PRIMARY product (position 1), slide 2 the second one. The task
 * points at the Content itself (ADR-0012).
 */
async function seedBase(db: TestDb) {
  await setCaptionTemplate(db, 'Nice! {produk} {link}')
  const contentId = nanoid()
  await db.insert(contents).values({ id: contentId, filename: 'a.jpg', jenis: 'carousel' })
  await db.insert(contentSlides).values({ id: nanoid(), contentId, filename: 'b.jpg', position: 2 })
  await seedPrimaryProduct(db, contentId, { name: 'Yellow Dress', shopeeLink: 'https://shopee.ee/a' })
  await seedSecondaryProduct(db, contentId, { name: 'White Blouse', shopeeLink: 'https://shopee.ee/b' })
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 2 })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, contentId, huntId })
  return { contentId, accountId, huntId, taskId }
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
    expect(result[0].captionTemplate).toBe('Nice! {produk} {link}')
    expect(result[0].caption).toBe('Nice! Yellow Dress, White Blouse https://shopee.ee/a') // pre-rendered, siap copy
    expect(result[0].accountUsername).toBe('agent.one')

    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task?.status).toBe('assigned')
    expect(task?.accountId).toBe(accountId)
  })

  it('prefers the live product links over stale join-row snapshots (ADR-0003)', async () => {
    const db = await createTestDb()
    const { contentId } = await seedBase(db)
    // Photo a.jpg's primary product now has DIRECT catalog links; the
    // affiliate link lives in product_affiliate_links.
    const accountIdShopee = nanoid()
    const accountIdTiktok = nanoid()
    await db.insert(accounts).values([
      { id: accountIdShopee, username: 'Rina', platform: 'shopee' },
      { id: accountIdTiktok, username: 'Rina', platform: 'tiktok' },
    ])
    const productId = await relinkPrimary(db, contentId, {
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
    expect(result[0].caption).toBe('Nice! Yellow Dress, White Blouse https://s.shopee.co.id/aff-a')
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
    const { contentId } = await seedBase(db)
    await relinkPrimary(db, contentId, {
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
    const { contentId } = await seedBase(db)
    const accountIdShopee = nanoid()
    await db.insert(accounts).values({ id: accountIdShopee, username: 'Default', platform: 'shopee' })
    const productId = await relinkPrimary(db, contentId, {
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
    const { taskId } = await seedBase(db)

    const first = await fetchAndAssignTasks(db, 5)
    expect(first[0].caption).toBe('Nice! Yellow Dress, White Blouse https://shopee.ee/a')

    // Reset the task to pending, change the template, and fetch again.
    await db.update(tasks).set({ status: 'pending', accountId: null, assignedAt: null }).where(eq(tasks.id, taskId))
    await setCaptionTemplate(db, 'Racun! {produk} {link}')

    const second = await fetchAndAssignTasks(db, 5)
    expect(second).toHaveLength(1)
    expect(second[0].caption).toBe('Racun! Yellow Dress, White Blouse https://shopee.ee/a')
  })

  it('skips assignment for a Content without products (agent never posts a linkless comment)', async () => {
    const db = await createTestDb()
    // The Content exists but has no product — there is no affiliate link to post.
    const contentId = await seedContentWithoutProducts(db)
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 50 })
    const huntId = nanoid()
    await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
    const taskId = nanoid()
    await db.insert(tasks).values({ id: taskId, contentId, huntId })

    const result = await fetchAndAssignTasks(db, 5)
    // The task stays pending and unassigned — posting a linkless comment would be worse.
    expect(result).toHaveLength(0)
    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task.status).toBe('pending')
    expect(task.accountId).toBeNull()
  })

  it('sends a carousel as cover + slides, each mapped to its product by position', async () => {
    const db = await createTestDb()
    const { taskId } = await seedBase(db)

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(1)
    expect(result[0].taskId).toBe(taskId)
    // Cover (a.jpg) carries product 1, slide 2 (b.jpg) carries product 2.
    expect(result[0].photos.map((p) => p.url)).toEqual([
      'https://r2.example.com/a.jpg',
      'https://r2.example.com/b.jpg',
    ])
  })

  it('falls back to the primary product for slides beyond the product count', async () => {
    const db = await createTestDb()
    const { contentId } = await seedBase(db)
    // A third slide with no third product — it must still carry a valid link.
    await db.insert(contentSlides).values({ id: nanoid(), contentId, filename: 'c.jpg', position: 3 })

    const result = await fetchAndAssignTasks(db, 5)
    expect(result[0].photos).toHaveLength(3)
    expect(result[0].photos[2]).toEqual({
      url: 'https://r2.example.com/c.jpg',
      affiliateLink: 'https://shopee.ee/a',
      tiktokAffiliateLink: null,
      productName: 'Yellow Dress',
      brand: 'Livou',
    })
  })

  it('sends a single photo as one photo only', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db, { name: 'Serum', shopeeLink: 'https://shopee.ee/s' })
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 5 })
    const huntId = nanoid()
    await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
    await db.insert(tasks).values({ id: nanoid(), contentId, huntId })

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(1)
    expect(result[0].photos).toHaveLength(1)
  })

  it('does not assign a reel task (agent cannot post video comments yet)', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db, { jenis: 'reel' })
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 50 })
    const huntId = nanoid()
    await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
    const taskId = nanoid()
    await db.insert(tasks).values({ id: taskId, contentId, huntId })

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(0)
    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task.status).toBe('pending')
    expect(task.accountId).toBeNull()
  })

  it('never assigns a legacy task with no Content', async () => {
    const db = await createTestDb()
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 50 })
    const huntId = nanoid()
    await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
    const taskId = nanoid()
    // Rows created before the collection removal keep a NULL content_id.
    await db.insert(tasks).values({ id: taskId, contentId: null, huntId })

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(0)
    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task.status).toBe('pending')
    expect(task.accountId).toBeNull()
  })

  it('does not exceed the daily limit of an account', async () => {
    const db = await createTestDb()
    const { contentId, accountId } = await seedBase(db)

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
      { id: fillerTasks[0], contentId, huntId: fillerHunts[0], status: 'done' },
      { id: fillerTasks[1], contentId, huntId: fillerHunts[1], status: 'done' },
    ])
    await db.insert(postings).values([
      { id: nanoid(), taskId: fillerTasks[0], accountId, targetPostUrl: 'u1', commentPermalink: 'c1', captionUsed: 'x', postedAt: postedNow },
      { id: nanoid(), taskId: fillerTasks[1], accountId, targetPostUrl: 'u2', commentPermalink: 'c2', captionUsed: 'x', postedAt: postedNow },
    ])

    const result = await fetchAndAssignTasks(db, 5)
    expect(result).toHaveLength(0)
  })

  it('does not assign a task whose Content lost all its products after generation', async () => {
    const db = await createTestDb()
    const { contentId, taskId } = await seedBase(db)
    // The last product is removed between generation and fetch — the EXISTS
    // guard in the pending query must catch it, not buildPayload.
    await db.delete(contentProducts).where(eq(contentProducts.contentId, contentId))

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
    const { contentId } = await seedBase(db)
    await db.update(accounts).set({ dailyLimit: 100 })
    for (let i = 0; i < 4; i++) {
      const huntId = nanoid()
      await db.insert(hunts).values({ id: huntId, postUrl: `https://threads.net/@x/post/extra-${i}`, authorUsername: 'x' })
      await db.insert(tasks).values({ id: nanoid(), contentId, huntId })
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
