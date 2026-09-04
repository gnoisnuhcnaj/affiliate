import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, contentProducts, contents, unggahans } from '@/db/schema'
import {
  countActiveRowsForContent,
  deleteQueueRow,
  listQueueRows,
  recordCompletion,
  recordFailure,
  recordSubmission,
  upsertQueueRows,
} from '@/lib/api-auto-schedule'

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedContent(db: Db): Promise<string> {
  const id = nanoid()
  await db.insert(contents).values({ id, filename: `pic-${id}.jpg` })
  await db.insert(contentProducts).values({
    id: nanoid(),
    contentId: id,
    productId: null,
    productName: 'Serum Glowing',
    brand: 'Livou',
    shopeeLink: 'https://shopee.ee/serum',
    tiktokLink: null,
    // Legacy mirror column, NOT NULL — mirrors the Shopee link.
    affiliateLink: 'https://shopee.ee/serum',
  })
  return id
}

async function seedAccount(db: Db, platform: string, username = 'janjushop'): Promise<string> {
  const id = nanoid()
  await db.insert(accounts).values({ id, platform, username })
  return id
}

const row = (contentId: string, accountId: string, platform: 'threads' | 'facebook' = 'threads') => ({
  contentId,
  platform,
  accountId,
  caption: 'Cek Serum Glowing di sini: https://shopee.ee/serum',
  productIds: [],
  scheduledFor: '2026-09-04',
  status: 'pending' as const,
  externalPostId: null,
  publishedUrl: null,
  failureReason: null,
})

describe('upsertQueueRows', () => {
  it('inserts new rows and leaves existing ones untouched', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')

    await upsertQueueRows(db, [row(contentId, accountId)])
    const afterFirst = await listQueueRows(db)
    expect(afterFirst).toHaveLength(1)
    const firstId = afterFirst[0]?.id

    // Re-running the build must not duplicate rows nor reset a row the user
    // has already acted on.
    await db.update(autoScheduleQueue).set({ caption: 'diedit' }).where(eq(autoScheduleQueue.id, String(firstId)))
    await upsertQueueRows(db, [row(contentId, accountId)])

    const afterSecond = await listQueueRows(db)
    expect(afterSecond).toHaveLength(1)
    expect(afterSecond[0]?.caption).toBe('diedit')
  })

  it('stores the account id explicitly, not the username', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads', 'some.name')
    await upsertQueueRows(db, [row(contentId, accountId)])
    const [stored] = await listQueueRows(db)
    expect(stored?.accountId).toBe(accountId)
  })
})

describe('recordSubmission', () => {
  it('moves a pending row to progress and keeps the engine post id', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    const [before] = await listQueueRows(db)

    await recordSubmission(db, String(before?.id), 'post-xyz')
    const [after] = await listQueueRows(db)
    expect(after?.status).toBe('progress')
    expect(after?.externalPostId).toBe('post-xyz')
  })
})

describe('recordCompletion', () => {
  it('records the URL and links the Unggahan created from the row', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    const [before] = await listQueueRows(db)

    const unggahanId = nanoid()
    await db.insert(unggahans).values({
      id: unggahanId,
      contentId,
      platform: 'threads',
      socialAccountId: accountId,
      linkUpload: 'https://www.threads.com/@janjushop/post/abc',
      uploadedAt: '2026-09-04',
    })

    await recordCompletion(db, String(before?.id), {
      publishedUrl: 'https://www.threads.com/@janjushop/post/abc',
      unggahanId,
    })
    const [after] = await listQueueRows(db)
    expect(after?.status).toBe('completed')
    expect(after?.publishedUrl).toBe('https://www.threads.com/@janjushop/post/abc')
    expect(after?.unggahanId).toBe(unggahanId)
  })
})

describe('recordFailure', () => {
  it('keeps the row visible with its reason', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    const [before] = await listQueueRows(db)

    await recordFailure(db, String(before?.id), 'engine down')
    const [after] = await listQueueRows(db)
    expect(after?.status).toBe('failed')
    expect(after?.failureReason).toBe('engine down')
  })
})

describe('countActiveRowsForContent', () => {
  it('counts only rows that are still in play', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const threads = await seedAccount(db, 'threads')
    const facebook = await seedAccount(db, 'facebook')
    await upsertQueueRows(db, [row(contentId, threads, 'threads'), row(contentId, facebook, 'facebook')])
    const rows = await listQueueRows(db)

    expect(await countActiveRowsForContent(db, contentId)).toBe(2)

    await recordCompletion(db, String(rows[0]?.id), {
      publishedUrl: 'https://www.threads.com/@janjushop/post/abc',
      unggahanId: null,
    })
    // Completed rows are history, not work — deleting the Content must not be
    // blocked by them.
    expect(await countActiveRowsForContent(db, contentId)).toBe(1)
  })
})

describe('deleteQueueRow', () => {
  it('removes the row', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    const [before] = await listQueueRows(db)

    await deleteQueueRow(db, String(before?.id))
    expect(await listQueueRows(db)).toHaveLength(0)
  })
})
