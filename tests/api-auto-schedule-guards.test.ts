import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, contentProducts, contents } from '@/db/schema'
import { deleteLibraryItem } from '@/lib/api-library'
import { countActiveRowsForContent, recordCompletion, upsertQueueRows } from '@/lib/api-auto-schedule'
import type { AutoSchedulePlatform } from '@/lib/auto-schedule'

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
    affiliateLink: 'https://shopee.ee/serum',
  })
  return id
}

async function seedAccount(db: Db, platform: string): Promise<string> {
  const id = nanoid()
  await db.insert(accounts).values({ id, platform, username: 'janjushop' })
  return id
}

const row = (contentId: string, accountId: string, platform: AutoSchedulePlatform = 'threads') => ({
  contentId,
  platform,
  accountId,
  caption: 'Cek Serum Glowing',
  productIds: [],
  scheduledFor: '2026-09-04',
  status: 'pending' as const,
  externalPostId: null,
  publishedUrl: null,
  failureReason: null,
})

describe('deleteLibraryItem — penolakan karena antrean aktif', () => {
  it('refuses to delete a Content whose queue row is still pending', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])

    const result = await deleteLibraryItem(db, contentId)
    expect(result.ok).toBe(false)
  })

  it('refuses while a row is in progress', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    await db
      .update(autoScheduleQueue)
      .set({ status: 'progress', externalPostId: 'post-1' })

    expect((await deleteLibraryItem(db, contentId)).ok).toBe(false)
  })

  it('refuses while a row is failed — the failure must stay visible', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    await db.update(autoScheduleQueue).set({ status: 'failed', failureReason: 'engine down' })

    expect((await deleteLibraryItem(db, contentId)).ok).toBe(false)
  })

  it('ALLOWS deletion once every row is completed — history must not lock old Content', async () => {
    // If completed rows counted, old Content would become undeletable forever.
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    const rows = await db.select({ id: autoScheduleQueue.id }).from(autoScheduleQueue)
    for (const r of rows) {
      await recordCompletion(db, r.id, { publishedUrl: 'https://www.threads.com/@janjushop/post/a', unggahanId: null })
    }

    expect(await countActiveRowsForContent(db, contentId)).toBe(0)
    expect((await deleteLibraryItem(db, contentId)).ok).toBe(true)
  })

  it('does NOT block deletion on a platform no engine can post', async () => {
    // A pending Shopee row can never leave the queue by itself — there is no
    // engine for it (ADR-0022). Counting it as active work would make the
    // Content undeletable forever, which is a lock with no way out.
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const shopee = await seedAccount(db, 'shopee')
    await upsertQueueRows(db, [row(contentId, shopee, 'shopee')])

    expect((await deleteLibraryItem(db, contentId)).ok).toBe(true)
  })

  it('allows deletion when there is no queue row at all', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    expect((await deleteLibraryItem(db, contentId)).ok).toBe(true)
  })

  it('cascades queue rows away when the Content does go', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    await db.update(autoScheduleQueue).set({ status: 'completed' })

    await deleteLibraryItem(db, contentId)
    const leftover = await db.select().from(autoScheduleQueue)
    expect(leftover).toHaveLength(0)
  })
})
