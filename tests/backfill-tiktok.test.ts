import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import {
  accounts,
  autoSchedulePublications,
  contentProducts,
  contents,
  products,
  unggahanProducts,
  unggahans,
} from '@/db/schema'
import { backfillTiktokPublication } from '@/lib/api-auto-schedule'

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedContent(db: Db, contentCode = '099-S'): Promise<string> {
  const id = nanoid()
  await db.insert(contents).values({ id, filename: `pic-${id}.jpg`, contentCode })
  return id
}

async function seedProduct(db: Db, contentId: string): Promise<string> {
  const id = nanoid()
  await db.insert(products).values({
    id,
    brand: 'Livou',
    name: 'Aluna Top',
    photoFilename: 'p.jpg',
    shopeeLink: 'https://shopee.ee/alunatop',
    tiktokLink: null,
    picName: 'Jan',
  })
  await db.insert(contentProducts).values({
    id: nanoid(),
    contentId,
    productId: id,
    productName: 'Aluna Top',
    brand: 'Livou',
    shopeeLink: 'https://shopee.ee/alunatop',
    tiktokLink: null,
    affiliateLink: 'https://shopee.ee/alunatop',
    position: 1,
  })
  return id
}

async function seedAccount(db: Db, platform = 'tiktok'): Promise<string> {
  const id = nanoid()
  await db.insert(accounts).values({ id, platform, username: 'janjushop' })
  return id
}

/** The Materi Publikasi Bersama, when the Content has one. */
async function seedDraft(
  db: Db,
  contentId: string,
  values: { caption?: string; commentText?: string },
): Promise<void> {
  await db.insert(autoSchedulePublications).values({
    id: nanoid(),
    contentId,
    // Both are NOT NULL on the draft: an empty string is the "not written yet"
    // value there, not null. That is also why the assertions below check for
    // null on the UNGGAHAN — `createUnggahan` maps an empty caption to null.
    caption: values.caption ?? '',
    commentText: values.commentText ?? '',
    commentBlocks: [],
    revision: 1,
  })
}

describe('backfillTiktokPublication', () => {
  it('creates the missing TikTok Unggahan for an old Content', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    await seedProduct(db, contentId)
    const accountId = await seedAccount(db)

    await backfillTiktokPublication(db, contentId, {
      accountId,
      link: 'https://www.tiktok.com/@janjushop/video/555',
      uploadedAt: '2026-09-05',
    })

    const rows = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    expect(rows).toHaveLength(1)
    expect(rows[0]?.platform).toBe('tiktok')
    expect(rows[0]?.linkUpload).toBe('https://www.tiktok.com/@janjushop/video/555')
  })

  it('keeps the clock time the operator entered, not just the day', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    await seedProduct(db, contentId)
    const accountId = await seedAccount(db)

    // The dialog asks for "Tanggal & jam (WIB)" with a datetime-local input, so
    // the value arriving here carries both. A route that accepted only
    // YYYY-MM-DD silently replaced it with today — the operator's hour vanished
    // and every row in the panel read as a day with no time.
    await backfillTiktokPublication(db, contentId, {
      accountId,
      link: 'https://www.tiktok.com/@janjushop/video/560',
      uploadedAt: '2026-09-05T14:30',
    })

    const rows = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    expect(rows[0]?.uploadedAt).toBe('2026-09-05T14:30')
  })

  it('still accepts a day-only value, so an older edit is not forced to invent a time', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    await seedProduct(db, contentId)
    const accountId = await seedAccount(db)

    await backfillTiktokPublication(db, contentId, {
      accountId,
      link: 'https://www.tiktok.com/@janjushop/video/561',
      uploadedAt: '2026-09-05',
    })

    const rows = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    expect(rows[0]?.uploadedAt).toBe('2026-09-05')
  })

  it('markets the Content products, so the Unggahan is not hollow', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const productId = await seedProduct(db, contentId)
    const accountId = await seedAccount(db)

    await backfillTiktokPublication(db, contentId, {
      accountId,
      link: 'https://www.tiktok.com/@janjushop/video/556',
      uploadedAt: '2026-09-05',
    })

    // Products live in the relation table, not on the unggahans row.
    const rows = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    const links = await db
      .select()
      .from(unggahanProducts)
      .where(eq(unggahanProducts.unggahanId, String(rows[0]?.id)))
    expect(links.map((l) => l.productId)).toEqual([productId])
  })

  it('refuses when the Content already went out on TikTok — no duplicates', async () => {
    // Posting twice to TikTok for one Content would inflate /uploaded and make
    // the source of every copy ambiguous.
    const db = await createTestDb()
    const contentId = await seedContent(db)
    await seedProduct(db, contentId)
    const accountId = await seedAccount(db)

    await backfillTiktokPublication(db, contentId, {
      accountId,
      link: 'https://www.tiktok.com/@janjushop/video/557',
      uploadedAt: '2026-09-05',
    })
    await expect(
      backfillTiktokPublication(db, contentId, {
        accountId,
        link: 'https://www.tiktok.com/@janjushop/video/558',
        uploadedAt: '2026-09-05',
      }),
    ).rejects.toThrow(/sudah/)
  })

  it('refuses a link that is not from TikTok', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    await seedProduct(db, contentId)
    const accountId = await seedAccount(db)

    await expect(
      backfillTiktokPublication(db, contentId, {
        accountId,
        link: 'https://shopee.co.id/product/1',
        uploadedAt: '2026-09-05',
      }),
    ).rejects.toThrow(/TikTok/)
    expect(await db.select().from(unggahans)).toHaveLength(0)
  })

  it('refuses a Content with no products — it could not be marketed anyway', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db)

    await expect(
      backfillTiktokPublication(db, contentId, {
        accountId,
        link: 'https://www.tiktok.com/@janjushop/video/559',
        uploadedAt: '2026-09-05',
      }),
    ).rejects.toThrow(/produk/i)
  })

  /**
   * Reported 2026-10-01: a TikTok publication recorded through this dialog
   * showed an EMPTY Caption in /uploaded while the Content's draft plainly had
   * one. This path sent no caption at all — `recordManualStage` has read the
   * draft since it was written, and the two paths disagreed about what went
   * out on the post.
   */
  it("carries the shared draft's caption onto the publication", async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db)
    await seedProduct(db, contentId)
    await seedDraft(db, contentId, { caption: 'guguk ku canrik banget' })

    const id = await backfillTiktokPublication(db, contentId, {
      accountId,
      link: 'https://www.tiktok.com/@janjushop/video/1',
      uploadedAt: '2026-09-05',
    })

    const row = (await db.select().from(unggahans).where(eq(unggahans.id, id)))[0]
    expect(row.caption).toBe('guguk ku canrik banget')
  })

  it('leaves the caption unset for a Content with no draft', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db)
    await seedProduct(db, contentId)

    const id = await backfillTiktokPublication(db, contentId, {
      accountId,
      link: 'https://www.tiktok.com/@janjushop/video/1',
      uploadedAt: '2026-09-05',
    })

    const row = (await db.select().from(unggahans).where(eq(unggahans.id, id)))[0]
    expect(row.caption).toBeNull()
  })
})
