import { beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import type { DbConnection } from '@/db'
import { accounts, collections, collectionContents, hunts, contentProducts, contents, postings, products, tasks, unggahans } from '@/db/schema'
import { startOfTodayIso } from '@/lib/day-window'
import { dispatchTool } from '@/lib/mcp-tools'
import type { McpStorage } from '@/lib/mcp-tools'

// r2Configured() requires the full S3_* set; tests never touch real storage
// (the screenshot tool runs behind the injectable fake storage), so a minimal
// fake config is enough to pass the configured() gate.
beforeAll(() => {
  process.env.S3_ENDPOINT ??= 'https://s3.example.com'
  process.env.S3_ACCESS_KEY ??= 'test-key'
  process.env.S3_SECRET_KEY ??= 'test-secret'
  process.env.S3_BUCKET ??= 'test-bucket'
  process.env.S3_PUBLIC_URL ??= 'https://cdn.example.com'
})

async function seedAssignedTask(db: DbConnection) {
  const collectionId = nanoid()
  await db.insert(collections).values({ id: collectionId, name: 'Outfit A', captionTemplate: 'Nice! {link}' })
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 50 })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, collectionId, huntId, status: 'assigned', accountId })
  return { collectionId, accountId, huntId, taskId }
}

/** Registers a product and links it to a photo as its PRIMARY featured row (ADR-0008). */
async function seedPrimaryProduct(
  db: DbConnection,
  contentId: string,
  opts: { name?: string; brand?: string; shopeeLink: string },
): Promise<string> {
  const productId = nanoid()
  const productName = opts.name ?? 'Yellow Dress'
  const brand = opts.brand ?? 'Livou'
  await db.insert(products).values({
    id: productId,
    brand,
    name: productName,
    photoFilename: 'p.jpg',
    shopeeLink: opts.shopeeLink,
    picName: 'p',
  })
  await db.insert(contentProducts).values({
    id: nanoid(),
    contentId,
    productId,
    productName,
    brand,
    shopeeLink: opts.shopeeLink,
    tiktokLink: null,
    affiliateLink: opts.shopeeLink,
  })
  return productId
}

const fakeStorage: McpStorage & { uploads: Array<{ filename: string }> } = {
  uploads: [],
  r2Configured: () => true,
  async uploadPhoto(filename) {
    this.uploads.push({ filename })
  },
}

function resetFakeStorage() {
  fakeStorage.uploads.length = 0
}

describe('dispatchTool — write cycle', () => {
  it('heartbeat logs activity and returns ok', async () => {
    const db = await createTestDb()
    const result = await dispatchTool(db, 'heartbeat', {})
    expect(result.isError).toBe(false)
    expect(JSON.parse(result.text)).toEqual({ ok: true })
  })

  it('fetchTasks assigns pending tasks with valid payloads', async () => {
    const db = await createTestDb()
    const { collectionId, huntId, taskId } = await seedAssignedTask(db)
    // fetchAndAssignTasks only picks PENDING tasks; flip the seeded assigned
    // one back so this test exercises the assignment path itself.
    await db.update(tasks).set({ status: 'pending', accountId: null, assignedAt: null }).where(eq(tasks.id, taskId))
    // A fetchable task also needs at least one postable (single_photo) content
    // with a primary product in its collection.
    const contentId = nanoid()
    await db.insert(contents).values({ id: contentId, filename: 'a.jpg' })
    await seedPrimaryProduct(db, contentId, { shopeeLink: 'https://s.shopee.co.id/x' })
    await db.insert(collectionContents).values({ collectionId, contentId, position: 0 })

    const result = await dispatchTool(db, 'fetchTasks', {})
    expect(result.isError).toBe(false)
    const { tasks: payloads } = JSON.parse(result.text)
    expect(payloads.length).toBeGreaterThan(0)
    expect(payloads[0].taskId).toBe(taskId)
    expect(payloads[0].caption).toContain('https://s.shopee.co.id/x')

    const row = (await db.select().from(tasks).where(eq(tasks.huntId, huntId)))[0]
    expect(row.status).toBe('assigned')
  })

  it('fetchTasks clamps out-of-range limits like the REST route', async () => {
    const db = await createTestDb()
    for (const bad of [-5, 999]) {
      const result = await dispatchTool(db, 'fetchTasks', { limit: bad })
      expect(result.isError).toBe(false)
    }
  })

  it('claimTask renews a assigned task; wrong state errors exactly like REST', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssignedTask(db)

    const okResult = await dispatchTool(db, 'claimTask', { taskId })
    expect(okResult.isError).toBe(false)
    expect(JSON.parse(okResult.text)).toEqual({ ok: true })

    const failResult = await dispatchTool(db, 'claimTask', { taskId: 'missing' })
    expect(failResult).toEqual({ isError: true, text: 'task not in assigned state' })
  })

  it('failTask records reason; missing taskId errors', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssignedTask(db)

    const missing = await dispatchTool(db, 'failTask', {})
    expect(missing).toEqual({ isError: true, text: 'taskId is required' })

    const okResult = await dispatchTool(db, 'failTask', { taskId, reason: 'popup blocked' })
    expect(okResult.isError).toBe(false)
    const row = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(row.status).toBe('failed')
    expect(row.failureReason).toBe('popup blocked')
  })

  it('reportPosting happy path completes task and marks hunt used', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssignedTask(db)

    const result = await dispatchTool(db, 'reportPosting', {
      taskId,
      commentPermalink: 'https://threads.net/@agent/comment/9',
      captionUsed: 'Nice! link',
      postedAt: '2026-08-13T14:00:00+07:00',
      targetSnapshot: { authorUsername: 'x', metrics: { likes: 3 } },
    })
    expect(result.isError).toBe(false)
    expect(JSON.parse(result.text)).toEqual({ ok: true })

    const postingRow = (await db.select().from(postings))[0]
    expect(postingRow.postedAt).toBe('2026-08-13T07:00:00.000Z') // UTC normalized
    const taskRow = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(taskRow.status).toBe('done')
  })

  it('reportPosting parser failures carry the exact REST error strings', async () => {
    const db = await createTestDb()
    const result = await dispatchTool(db, 'reportPosting', { taskId: 't' })
    expect(result).toEqual({
      isError: true,
      text: 'taskId, commentPermalink, captionUsed, postedAt are required',
    })

    const badDate = await dispatchTool(db, 'reportPosting', {
      taskId: 't',
      commentPermalink: 'https://a.b',
      captionUsed: 'c',
      postedAt: 'nope',
    })
    expect(badDate).toEqual({ isError: true, text: 'postedAt harus timestamp yang valid' })
  })

  it('reportHunt creates a hunt; invalid URL errors like REST', async () => {
    const db = await createTestDb()

    const badUrl = await dispatchTool(db, 'reportHunt', { postUrl: 'javascript:x', authorUsername: 'u' })
    expect(badUrl).toEqual({ isError: true, text: 'postUrl harus URL http(s) yang valid' })

    const okResult = await dispatchTool(db, 'reportHunt', {
      postUrl: 'https://threads.net/@viral/post/42',
      authorUsername: 'viral',
      metrics: { likes: 100 },
    })
    expect(okResult.isError).toBe(false)
    const body = JSON.parse(okResult.text)
    expect(body.created).toBe(true)
    const huntRow = (await db.select().from(hunts).where(eq(hunts.postUrl, 'https://threads.net/@viral/post/42')))[0]
    expect(huntRow).toBeDefined()
  })

  it('unknown tool name errors', async () => {
    const db = await createTestDb()
    const result = await dispatchTool(db, 'dropTable', {})
    expect(result.isError).toBe(true)
    expect(result.text).toContain('Unknown tool')
  })
})

describe('dispatchTool — attachFailureScreenshot ordering', () => {
  it('checks storage config first', async () => {
    const db = await createTestDb()
    await seedAssignedTask(db)
    resetFakeStorage()
    const unconfigured: McpStorage = { r2Configured: () => false, uploadPhoto: fakeStorage.uploadPhoto }

    const result = await dispatchTool(
      db,
      'attachFailureScreenshot',
      { taskId: 'any', dataBase64: Buffer.from('x').toString('base64'), mimeType: 'image/png' },
      unconfigured,
    )
    expect(result.isError).toBe(true)
    expect(result.text).toContain('Object storage belum dikonfigurasi')
    expect(fakeStorage.uploads.length).toBe(0)
  })

  it('checks task state BEFORE uploading (no orphan bytes)', async () => {
    const db = await createTestDb()
    await seedAssignedTask(db)
    resetFakeStorage()

    const result = await dispatchTool(db, 'attachFailureScreenshot', {
      taskId: 'not-a-task',
      dataBase64: Buffer.from('fake-image-bytes').toString('base64'),
      mimeType: 'image/png',
    })
    expect(result).toEqual({ isError: true, text: 'task not in assigned state' })
    expect(fakeStorage.uploads.length).toBe(0)
  })

  it('rejects disallowed mime types without uploading', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssignedTask(db)
    resetFakeStorage()

    const result = await dispatchTool(db, 'attachFailureScreenshot', {
      taskId,
      dataBase64: Buffer.from('gif').toString('base64'),
      mimeType: 'image/gif',
    })
    expect(result.isError).toBe(true)
    expect(result.text).toContain('JPG, PNG')
    expect(fakeStorage.uploads.length).toBe(0)
  })

  it('happy path uploads then attaches filename to the task', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssignedTask(db)
    resetFakeStorage()

    const result = await dispatchTool(db, 'attachFailureScreenshot', {
      taskId,
      dataBase64: Buffer.from('png-bytes').toString('base64'),
      mimeType: 'image/png',
    }, fakeStorage)
    expect(result.isError).toBe(false)
    const { filename } = JSON.parse(result.text)
    expect(filename.startsWith('screenshot-')).toBe(true)
    expect(fakeStorage.uploads.length).toBe(1)

    const row = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(row.failureScreenshot).toBe(filename)
    expect(row.status).toBe('assigned') // screenshot does NOT change state
  })
})

describe('dispatchTool — read tools', () => {
  it('listContentPhotos returns primary-product snapshots and filters by productId', async () => {
    const db = await createTestDb()
    const one = nanoid()
    const two = nanoid()
    await db.insert(contents).values([
      { id: one, filename: 'one.jpg' },
      { id: two, filename: 'two.jpg' },
    ])
    const serumId = await seedPrimaryProduct(db, one, { name: 'Serum', shopeeLink: 'https://s.shopee.co.id/live' })
    await seedPrimaryProduct(db, two, { name: 'Tote', brand: 'BagCo', shopeeLink: 'https://s.shopee.co.id/tote' })
    // two.jpg features a SECOND product — only the primary may surface.
    await db.insert(contentProducts).values({
      id: nanoid(),
      contentId: two,
      productId: null,
      position: 2,
      productName: 'Extra',
      brand: 'X',
      shopeeLink: 'https://x.example/e',
      affiliateLink: 'https://x.example/e',
    })

    const result = await dispatchTool(db, 'listContentPhotos', {})
    expect(result.isError).toBe(false)
    const list = JSON.parse(result.text)
    expect(list.length).toBe(2)
    const withSnapshot = list.find((p: { filename: string }) => p.filename === 'one.jpg')
    expect(withSnapshot.url).toBe('https://cdn.example.com/one.jpg') // from S3_PUBLIC_URL set in beforeAll
    expect(withSnapshot.affiliateLink).toBe('https://s.shopee.co.id/live') // primary snapshot
    expect(withSnapshot.productName).toBe('Serum')
    const multi = list.find((p: { filename: string }) => p.filename === 'two.jpg')
    expect(multi.productName).toBe('Tote') // position 1 wins over the Extra row

    // Filtering by a featured product keeps only contents featuring it.
    const filtered = JSON.parse((await dispatchTool(db, 'listContentPhotos', { productId: serumId })).text)
    expect(filtered.map((p: { filename: string }) => p.filename)).toEqual(['one.jpg'])
  })

  it('getTrackerSummary counts statuses and respects the WIB day window', async () => {
    const db = await createTestDb()
    const { accountId } = await seedAssignedTask(db)

    const justBeforeMidnight = new Date(new Date(startOfTodayIso(new Date())).getTime() - 60_000).toISOString()
    await db.insert(postings).values([
      {
        id: nanoid(),
        taskId: (await db.select().from(tasks))[0].id,
        collectionId: (await db.select().from(collections))[0].id,
        accountId,
        targetPostUrl: 'https://threads.net/@x/post/1',
        commentPermalink: 'https://threads.net/@a/c/old',
        captionUsed: 'c',
        postedAt: justBeforeMidnight, // yesterday WIB — must NOT count as today
      },
    ])

    const result = await dispatchTool(db, 'getTrackerSummary', {})
    expect(result.isError).toBe(false)
    const summary = JSON.parse(result.text)
    expect(summary.tasksByStatus.assigned).toBeGreaterThanOrEqual(1)
    expect(summary.accounts[0].usedToday).toBe(0) // boundary posting excluded
    expect(summary.accounts[0].remainingToday).toBe(summary.accounts[0].dailyLimit)
    expect(summary.recentPostings[0].commentPermalink).toBe('https://threads.net/@a/c/old')
  })
})

describe('dispatchTool — unggahan metrics cycle', () => {
  async function seedUnggahan(db: DbConnection, platform = 'threads') {
    const itemId = nanoid()
    await db.insert(contents).values({ id: itemId, filename: 'poster.jpg' })
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: '@livougroup', platform })
    const id = nanoid()
    await db.insert(unggahans).values({
      id,
      contentId: itemId,
      platform,
      socialAccountId: accountId,
      linkUpload: 'https://www.threads.net/@a/post/1',
      uploadedAt: '2026-08-25',
    })
    return id
  }

  it('listUnggahanMetricsQueue returns queued items with account names', async () => {
    const db = await createTestDb()
    const id = await seedUnggahan(db)

    const empty = await dispatchTool(db, 'listUnggahanMetricsQueue', {})
    expect(JSON.parse(empty.text).queue).toEqual([])

    await db.update(unggahans).set({ refreshStatus: 'queued' }).where(eq(unggahans.id, id))
    const result = await dispatchTool(db, 'listUnggahanMetricsQueue', {})
    expect(result.isError).toBe(false)
    const queue = JSON.parse(result.text).queue
    expect(queue).toHaveLength(1)
    expect(queue[0]).toMatchObject({ id, platform: 'threads', accountName: '@livougroup' })
  })

  it('reportUnggahanMetrics records a snapshot, clears the queue, mirrors REST errors', async () => {
    const db = await createTestDb()
    const id = await seedUnggahan(db)

    const missing = await dispatchTool(db, 'reportUnggahanMetrics', { id, metrics: {} })
    expect(missing).toEqual({ isError: true, text: 'metrics must not be empty' })

    const badValue = await dispatchTool(db, 'reportUnggahanMetrics', { id, metrics: { likes: -3 } })
    expect(badValue).toEqual({ isError: true, text: 'metric likes harus angka >= 0' })

    const unknown = await dispatchTool(db, 'reportUnggahanMetrics', { id: 'nope', metrics: { views: 5 } })
    expect(unknown).toEqual({ isError: true, text: 'unggahan tidak ditemukan' })

    await db.update(unggahans).set({ refreshStatus: 'queued' }).where(eq(unggahans.id, id))
    const okResult = await dispatchTool(db, 'reportUnggahanMetrics', {
      id,
      metrics: { views: 12000, likes: 300 },
      measuredAt: '2026-08-25T09:30:00+07:00',
    })
    expect(okResult.isError).toBe(false)
    expect(JSON.parse(okResult.text)).toEqual({ ok: true, delta: {} }) // first report → no delta

    const row = (await db.select().from(unggahans).where(eq(unggahans.id, id)))[0]
    expect(row.refreshStatus).toBe('idle') // out of the queue
    expect(row.latestMeasuredAt).toBe(new Date('2026-08-25T09:30:00+07:00').toISOString())

    // Second report computes delta against the previous snapshot.
    const second = await dispatchTool(db, 'reportUnggahanMetrics', {
      id,
      metrics: { views: 15000, likes: 280 },
    })
    expect(JSON.parse(second.text).delta).toEqual({ views: 3000, likes: -20 })
  })
})
