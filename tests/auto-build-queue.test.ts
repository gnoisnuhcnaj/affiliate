import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, contentProducts, contents, unggahans } from '@/db/schema'
import { buildQueueForContent, listQueueRows } from '@/lib/api-auto-schedule'

type Db = Awaited<ReturnType<typeof createTestDb>>

/**
 * The queue is built when the data that earns it is WRITTEN, not when a page is
 * read (ADR-0023). These tests run at the seam that decision created: one
 * function taking a database and a Content id, called from every place an
 * Unggahan is recorded.
 */

async function seedContent(db: Db): Promise<string> {
  const id = nanoid()
  // The handle the Content posts as on every platform (2026-09-26). Without
  // it the builder has no name to match a target Akun against, and every test
  // below would pass vacuously on an empty queue.
  await db.insert(contents).values({ id, filename: `pic-${id}.jpg`, accountUsername: 'janjushop' })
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

async function seedAccount(db: Db, platform: string, username = 'janjushop'): Promise<string> {
  const id = nanoid()
  await db.insert(accounts).values({ id, platform, username })
  return id
}

/** The TikTok publication that makes a Content eligible at all. */
async function seedTiktokUnggahan(db: Db, contentId: string, accountId: string): Promise<void> {
  await db.insert(unggahans).values({
    id: nanoid(),
    contentId,
    platform: 'tiktok',
    socialAccountId: accountId,
    linkUpload: 'https://www.tiktok.com/@janjushop/video/123',
    uploadedAt: '2026-09-04',
  })
}

describe('buildQueueForContent', () => {
  it('creates a row for each target platform the Content still owes', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const tiktokId = await seedAccount(db, 'tiktok')
    await seedAccount(db, 'threads')
    await seedAccount(db, 'facebook')
    await seedTiktokUnggahan(db, contentId, tiktokId)

    await buildQueueForContent(db, contentId)

    const rows = await listQueueRows(db)
    expect(rows.map((r) => r.platform).sort()).toEqual(['facebook', 'threads'])
  })

  it('builds a pending target row before TikTok is published', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    await seedAccount(db, 'threads')

    await buildQueueForContent(db, contentId)

    const rows = await listQueueRows(db)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.platform).toBe('threads')
    expect(rows[0]?.status).toBe('pending')
  })

  it('never makes the source platform a target', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const tiktokId = await seedAccount(db, 'tiktok')
    await seedAccount(db, 'threads')
    await seedTiktokUnggahan(db, contentId, tiktokId)

    await buildQueueForContent(db, contentId)

    expect((await listQueueRows(db)).some((r) => r.platform === 'tiktok')).toBe(false)
  })

  it('does not duplicate rows when called repeatedly', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const tiktokId = await seedAccount(db, 'tiktok')
    await seedAccount(db, 'threads')
    await seedTiktokUnggahan(db, contentId, tiktokId)

    // Repeat calls are the NORMAL case, not an edge case: the build runs every
    // time an Unggahan is written.
    await buildQueueForContent(db, contentId)
    await buildQueueForContent(db, contentId)
    await buildQueueForContent(db, contentId)

    expect(await listQueueRows(db)).toHaveLength(1)
  })

  it('leaves an edited caption and an advanced status untouched', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const tiktokId = await seedAccount(db, 'tiktok')
    await seedAccount(db, 'threads')
    await seedTiktokUnggahan(db, contentId, tiktokId)

    await buildQueueForContent(db, contentId)
    const [first] = await listQueueRows(db)
    await db
      .update(autoScheduleQueue)
      .set({ caption: 'diedit', status: 'progress' })
      .where(eq(autoScheduleQueue.id, String(first?.id)))

    await buildQueueForContent(db, contentId)

    const [after] = await listQueueRows(db)
    expect(after?.caption).toBe('diedit')
    expect(after?.status).toBe('progress')
  })

  it('skips a platform the Content already has an Unggahan for', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const tiktokId = await seedAccount(db, 'tiktok')
    const threadsId = await seedAccount(db, 'threads')
    await seedAccount(db, 'facebook')
    await seedTiktokUnggahan(db, contentId, tiktokId)
    await db.insert(unggahans).values({
      id: nanoid(),
      contentId,
      platform: 'threads',
      socialAccountId: threadsId,
      linkUpload: 'https://www.threads.com/@janjushop/post/abc',
      uploadedAt: '2026-09-04',
    })

    await buildQueueForContent(db, contentId)

    const rows = await listQueueRows(db)
    expect(rows.map((r) => r.platform)).toEqual(['facebook'])
  })

  it('creates no row when no target Akun shares the source username', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const tiktokId = await seedAccount(db, 'tiktok', 'janjushop')
    await seedAccount(db, 'threads', 'orang.lain')
    await seedTiktokUnggahan(db, contentId, tiktokId)

    await buildQueueForContent(db, contentId)

    expect(await listQueueRows(db)).toHaveLength(0)
  })

  it('carries the Content products onto the row', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const tiktokId = await seedAccount(db, 'tiktok')
    await seedAccount(db, 'threads')
    await seedTiktokUnggahan(db, contentId, tiktokId)

    await buildQueueForContent(db, contentId)

    const [row] = await listQueueRows(db)
    expect(row?.productIds).toEqual([])
    expect(row?.caption).toContain('Serum Glowing')
  })
})
