import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, contentProducts, contents, products, teamMembers, unggahans } from '@/db/schema'
import { getQueueRow, recordManual, upsertQueueRows } from '@/lib/api-auto-schedule'
import type { QueueRow } from '@/lib/auto-schedule'

type Db = Awaited<ReturnType<typeof createTestDb>>

/**
 * Reporting a manual upload (ADR-0023 / spec tiket 09).
 *
 * This logic used to live entirely in the route, which meant none of it was
 * tested — no test in this repo imports a route handler. Moving it to `lib/` is
 * what lets the newly opened fields (PIC, music, notes, date) have tests.
 */

/** A Content with a real registered product — a row cannot be closed without one. */
async function seedContent(db: Db): Promise<string> {
  const id = nanoid()
  const productId = nanoid()
  await db.insert(contents).values({ id, filename: `pic-${id}.jpg` })
  await db.insert(products).values({
    id: productId,
    brand: 'Livou',
    name: 'Serum Glowing',
    photoFilename: 'p.jpg',
    shopeeLink: 'https://shopee.ee/serum',
    tiktokLink: null,
    picName: 'Jan',
  })
  await db.insert(contentProducts).values({
    id: nanoid(),
    contentId: id,
    productId,
    productName: 'Serum Glowing',
    brand: 'Livou',
    shopeeLink: 'https://shopee.ee/serum',
    tiktokLink: null,
    affiliateLink: 'https://shopee.ee/serum',
    position: 1,
  })
  return id
}

async function seedMember(db: Db): Promise<string> {
  const id = nanoid()
  await db.insert(teamMembers).values({ id, name: 'Sinta', type: 'human' })
  return id
}

async function seedAccount(db: Db, platform: string, username = 'janjushop'): Promise<string> {
  const id = nanoid()
  await db.insert(accounts).values({ id, platform, username })
  return id
}

async function seedRow(
  db: Db,
  overrides: Partial<QueueRow> & { contentId: string; accountId: string },
): Promise<string> {
  const featured = await db
    .select({ productId: contentProducts.productId })
    .from(contentProducts)
    .where(eq(contentProducts.contentId, overrides.contentId))
  const full: QueueRow = {
    platform: 'threads',
    caption: 'Cek Serum Glowing',
    productIds: featured.map((f) => f.productId).filter((id): id is string => Boolean(id)),
    scheduledFor: '2026-09-06',
    status: 'pending',
    externalPostId: null,
    publishedUrl: null,
    failureReason: null,
    ...overrides,
  }
  await upsertQueueRows(db, [full])
  const [row] = await db.select().from(autoScheduleQueue).where(eq(autoScheduleQueue.contentId, full.contentId))
  return String(row?.id)
}

describe('recordManual', () => {
  it('closes a pending Threads row — the case that used to be refused', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    const rowId = await seedRow(db, { contentId, accountId, platform: 'threads' })

    await recordManual(db, rowId, {
      link: 'https://www.threads.com/@janjushop/post/abc',
      uploadedAt: '2026-09-06',
    })

    const after = await getQueueRow(db, rowId)
    expect(after?.status).toBe('completed')
    expect(after?.publishedUrl).toBe('https://www.threads.com/@janjushop/post/abc')
  })

  it('creates one Unggahan on the row platform', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    const rowId = await seedRow(db, { contentId, accountId, platform: 'threads' })

    await recordManual(db, rowId, {
      link: 'https://www.threads.com/@janjushop/post/abc',
      uploadedAt: '2026-09-06',
    })

    const created = await db.select().from(unggahans)
    expect(created).toHaveLength(1)
    expect(created[0]?.platform).toBe('threads')
    expect(created[0]?.socialAccountId).toBe(accountId)
  })

  it('refuses a link belonging to another platform even now that all platforms are open', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    const rowId = await seedRow(db, { contentId, accountId, platform: 'threads' })

    // A KNOWN other platform: detection is a UX assist, so an unrecognised host
    // passes on purpose (shorteners like shp.ee would otherwise be rejected).
    await expect(
      recordManual(db, rowId, {
        link: 'https://shopee.co.id/product/123',
        uploadedAt: '2026-09-06',
      }),
    ).rejects.toThrow(/platform/)
  })

  it('stores the caption, date, PIC, music, and notes it was given', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    const picMemberId = await seedMember(db)
    const rowId = await seedRow(db, { contentId, accountId, platform: 'threads' })

    await recordManual(db, rowId, {
      link: 'https://www.threads.com/@janjushop/post/abc',
      uploadedAt: '2026-09-07',
      caption: 'caption tangan',
      music: 'lagu',
      notes: 'catatan',
      picMemberId,
    })

    const [created] = await db.select().from(unggahans)
    expect(created?.caption).toBe('caption tangan')
    expect(created?.uploadedAt).toBe('2026-09-07')
    expect(created?.music).toBe('lagu')
    expect(created?.notes).toBe('catatan')
    expect(created?.picMemberId).toBe(picMemberId)
  })

  it('falls back to the row date when no date is given', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    const rowId = await seedRow(db, { contentId, accountId, platform: 'threads', scheduledFor: '2026-09-06' })

    await recordManual(db, rowId, { link: 'https://www.threads.com/@janjushop/post/abc' })

    const [created] = await db.select().from(unggahans)
    expect(created?.uploadedAt).toBe('2026-09-06')
  })

  it('corrects a completed row in place instead of adding a second Unggahan', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    const rowId = await seedRow(db, { contentId, accountId, platform: 'threads' })

    await recordManual(db, rowId, {
      link: 'https://www.threads.com/@janjushop/post/salah',
      uploadedAt: '2026-09-06',
    })
    await recordManual(db, rowId, {
      link: 'https://www.threads.com/@janjushop/post/benar',
      uploadedAt: '2026-09-06',
    })

    const created = await db.select().from(unggahans)
    expect(created).toHaveLength(1)
    expect(created[0]?.linkUpload).toBe('https://www.threads.com/@janjushop/post/benar')
    const after = await getQueueRow(db, rowId)
    expect(after?.publishedUrl).toBe('https://www.threads.com/@janjushop/post/benar')
  })

  it('leaves the caption and PIC alone when correcting only the link', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    const picMemberId = await seedMember(db)
    const rowId = await seedRow(db, { contentId, accountId, platform: 'threads' })

    await recordManual(db, rowId, {
      link: 'https://www.threads.com/@janjushop/post/abc',
      uploadedAt: '2026-09-06',
      caption: 'caption asli',
      picMemberId,
    })
    // A correction that names neither must not wipe either.
    await recordManual(db, rowId, { link: 'https://www.threads.com/@janjushop/post/benar' })

    const [created] = await db.select().from(unggahans)
    expect(created?.linkUpload).toBe('https://www.threads.com/@janjushop/post/benar')
    expect(created?.caption).toBe('caption asli')
    expect(created?.picMemberId).toBe(picMemberId)
  })

  it('refuses an empty link', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    const rowId = await seedRow(db, { contentId, accountId, platform: 'threads' })

    await expect(recordManual(db, rowId, { link: '  ' })).rejects.toThrow()
  })

  it('refuses a row that does not exist', async () => {
    const db = await createTestDb()
    await expect(
      recordManual(db, 'tidak-ada', { link: 'https://www.threads.com/@janjushop/post/abc' }),
    ).rejects.toThrow()
  })
})
