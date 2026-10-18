import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  productAffiliateLinks,
  products,
  unggahans,
} from '@/db/schema'
import { upsertQueueRows } from '@/lib/api-auto-schedule'
import { ensureStages, getStage } from '@/lib/publication-stages'
import { recordManualStage } from '@/lib/publication-manual'

/**
 * Manual recording is how a human closes a stage they did themselves. The two
 * promises pinned here: it never creates a second publication for one target,
 * and it locks the shared copy exactly once.
 */

type Db = Awaited<ReturnType<typeof createTestDb>>

/** The queue row's own mirror of its stages — asserted in two describes. */
async function queueStatus(db: Db, queueId: string): Promise<string | undefined> {
  const [row] = await db
    .select({ status: autoScheduleQueue.status })
    .from(autoScheduleQueue)
    .where(eq(autoScheduleQueue.id, queueId))
    .limit(1)
  return row?.status
}

async function seedTarget(db: Db, platform: string): Promise<{ contentId: string; queueId: string }> {
  const contentId = nanoid()
  await db.insert(contents).values({ id: contentId, filename: `pic-${contentId}.jpg` })
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, platform, username: `u-${accountId}` })
  // The product is linked through contentProducts so the queue row can carry a
  // real id: an Unggahan cannot be created without at least one product, and a
  // test that skipped it would not cover the real recording path.
  const productId = await seedProductOnly(db)
  await upsertQueueRows(db, [
    {
      contentId,
      platform: platform as 'facebook',
      accountId,
      caption: 'caption',
      productIds: [productId],
      scheduledFor: '2026-09-10',
      status: 'pending',
      externalPostId: null,
      publishedUrl: null,
      failureReason: null,
    },
  ])
  const [row] = await db.select().from(autoScheduleQueue).where(eq(autoScheduleQueue.contentId, contentId)).limit(1)
  const queueId = String(row?.id)
  await ensureStages(db, queueId, platform)
  return { contentId, queueId }
}

async function seedProductOnly(db: Db): Promise<string> {
  const productId = nanoid()
  await db.insert(products).values({
    id: productId,
    name: 'Serum Glowing',
    brand: 'Livou',
    picName: 'PIC',
    photoFilename: `p-${productId}.jpg`,
    shopeeLink: 'https://shopee.co.id/direct',
  })
  return productId
}

async function seedPublicationWithLinks(db: Db, contentId: string): Promise<void> {
  const productId = nanoid()
  await db.insert(products).values({
    id: productId,
    name: 'Serum Glowing',
    brand: 'Livou',
    picName: 'PIC',
    photoFilename: `p-${productId}.jpg`,
    shopeeLink: 'https://shopee.co.id/direct',
  })
  const affiliateId = nanoid()
  await db.insert(accounts).values({ id: affiliateId, platform: 'shopee', username: `aff-${affiliateId}` })
  await db.insert(productAffiliateLinks).values({
    id: nanoid(),
    productId,
    affiliateAccountId: affiliateId,
    platform: 'shopee',
    link: 'https://aff.shopee/serum',
  })
  const { contentProducts } = await import('@/db/schema')
  await db.insert(contentProducts).values({
    id: nanoid(),
    contentId,
    productId,
    position: 1,
    productName: 'Serum Glowing',
    brand: 'Livou',
    shopeeLink: 'https://shopee.co.id/direct',
    affiliateLink: 'https://shopee.co.id/direct',
  })
  await db.insert(autoSchedulePublications).values({
    id: nanoid(),
    contentId,
    caption: 'Caption bersama',
    commentText: 'Teks komentar',
    revision: 3,
  })
}

describe('recordManualStage — main post', () => {
  it('records the main post and leaves the comment pending', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://www.facebook.com/@u/post/abc',
      publishedAtInput: '2026-09-10T14:30',
      expectedRevision: 3,
    })

    const main = await getStage(db, queueId, 'main')
    const comment = await getStage(db, queueId, 'comment')

    expect(main?.status).toBe('completed')
    expect(main?.resultUrl).toBe('https://www.facebook.com/@u/post/abc')
    expect(main?.timePrecision).toBe('instant')
    // The whole point of stages: a published main post is not a finished job.
    expect(comment?.status).toBe('pending')
  })

  it('creates exactly one Unggahan even when the same result is submitted twice', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)
    const input = {
      kind: 'main' as const,
      url: 'https://www.facebook.com/@u/post/abc',
      publishedAtInput: '2026-09-10T14:30',
      expectedRevision: 3,
    }

    await recordManualStage(db, queueId, input)
    // A second submit with the same URL is a correction of the same record,
    // never a second publication.
    await recordManualStage(db, queueId, { ...input, expectedRevision: undefined })

    const created = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    expect(created).toHaveLength(1)
  })

  it('leaves the draft editable after recording (2026-09-24)', async () => {
    // Was: the record froze the draft and wrote a product snapshot. Nothing is
    // frozen now — the draft stays editable so a correction can be saved
    // straight after recording. The Unggahan still carries the caption, which
    // is what actually went out.
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://www.facebook.com/@u/post/abc',
      publishedAtInput: '2026-09-10T14:30',
      expectedRevision: 3,
    })

    const [draft] = await db
      .select()
      .from(autoSchedulePublications)
      .where(eq(autoSchedulePublications.contentId, contentId))
      .limit(1)

    expect(draft?.lockedAt).toBeNull()
    expect(draft?.snapshot).toBeNull()
  })

  it('refuses a URL that belongs to another platform', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await expect(
      recordManualStage(db, queueId, {
        kind: 'main',
        url: 'https://www.tiktok.com/@u/video/123',
        publishedAtInput: '2026-09-10T14:30',
        expectedRevision: 3,
      }),
    ).rejects.toThrow(/Facebook/i)
  })

  it('refuses a missing time rather than inventing one', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await expect(
      recordManualStage(db, queueId, {
        kind: 'main',
        url: 'https://www.facebook.com/@u/post/abc',
        publishedAtInput: '',
        expectedRevision: 3,
      }),
    ).rejects.toThrow(/Tanggal dan jam/i)
  })
})

describe('recordManualStage — comment', () => {
  it('refuses a comment before the main post exists', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await expect(
      recordManualStage(db, queueId, {
        kind: 'comment',
        url: 'https://www.facebook.com/@u/post/abc/reply/1',
        publishedAtInput: '2026-09-10T15:00',
      }),
    ).rejects.toThrow(/Postingan utama/i)
  })

  it('records the comment without creating another Unggahan', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://www.facebook.com/@u/post/abc',
      publishedAtInput: '2026-09-10T14:30',
      expectedRevision: 3,
    })
    await recordManualStage(db, queueId, {
      kind: 'comment',
      url: 'https://www.facebook.com/@u/post/abc/reply/1',
      publishedAtInput: '2026-09-10T15:00',
    })

    const comment = await getStage(db, queueId, 'comment')
    expect(comment?.status).toBe('completed')
    expect(comment?.method).toBe('manual')

    const created = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    expect(created).toHaveLength(1)
  })

  it('refuses a comment recorded before its own main post', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://www.facebook.com/@u/post/abc',
      publishedAtInput: '2026-09-10T14:30',
      expectedRevision: 3,
    })

    await expect(
      recordManualStage(db, queueId, {
        kind: 'comment',
        url: 'https://www.facebook.com/@u/post/abc/reply/1',
        publishedAtInput: '2026-09-10T10:00',
      }),
    ).rejects.toThrow(/lebih awal/i)
  })

  it('refuses a comment link from another platform — same gate as the main post', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://www.facebook.com/@u/post/abc',
      publishedAtInput: '2026-09-10T14:30',
      expectedRevision: 3,
    })

    await expect(
      recordManualStage(db, queueId, {
        kind: 'comment',
        url: 'https://www.tiktok.com/@u/video/123',
        publishedAtInput: '2026-09-10T15:00',
      }),
    ).rejects.toThrow(/Link harus berasal dari facebook/)
  })
})

describe('recordManualStage — Shopee cart', () => {
  it('requires the cart confirmation and records no comment stage', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'shopee')
    await seedPublicationWithLinks(db, contentId)

    await expect(
      recordManualStage(db, queueId, {
        kind: 'main',
        url: 'https://shopee.co.id/product/1',
        publishedAtInput: '2026-09-10T14:30',
        expectedRevision: 3,
        cartConfirmed: false,
      }),
    ).rejects.toThrow(/keranjang/i)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://shopee.co.id/product/1',
      publishedAtInput: '2026-09-10T14:30',
      expectedRevision: 3,
      cartConfirmed: true,
    })

    // The confirmation rides on the main post — Shopee has no cart STEP, so the
    // assertion is stored where the recording that carried it lives.
    const main = await getStage(db, queueId, 'main')
    expect(main?.status).toBe('completed')
    expect(main?.cartConfirmed).toBe(true)
    await expect(getStage(db, queueId, 'cart')).resolves.toBeNull()
    await expect(getStage(db, queueId, 'comment')).resolves.toBeNull()
  })

  it('refuses a cart stage outright — it is not a step any more', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'shopee')
    await seedPublicationWithLinks(db, contentId)

    await expect(
      recordManualStage(db, queueId, {
        kind: 'cart',
        url: 'https://shopee.co.id/product/1',
        publishedAtInput: '2026-09-10T14:30',
      }),
    ).rejects.toThrow(/tidak berlaku/i)
  })

  it('still closes a LEGACY cart stage when the main post is recorded', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'shopee')
    await seedPublicationWithLinks(db, contentId)

    // Rows written before Shopee became a single-step target carry a cart stage
    // that no one can record. Closing it here is what keeps such a row from
    // reading as outstanding work forever.
    await db.insert(autoScheduleStages).values({
      id: nanoid(),
      queueId,
      kind: 'cart',
      status: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://shopee.co.id/product/1',
      publishedAtInput: '2026-09-10T14:30',
      cartConfirmed: true,
    })

    const cart = await getStage(db, queueId, 'cart')
    expect(cart?.status).toBe('completed')
    expect(cart?.cartConfirmed).toBe(true)
    expect(await queueStatus(db, queueId)).toBe('completed')
  })
})

/**
 * The comment column and the method column are both historical records, and
 * both have one wrong way to be filled: re-deriving them from the live draft
 * later, which reports what the copy says NOW rather than what went out.
 */
describe('recordManualStage — what actually went out', () => {
  it('captures the composed comment on the Unggahan when the stage is recorded', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://www.facebook.com/@u/post/abc',
      publishedAtInput: '2026-09-10T14:30',
    })
    await recordManualStage(db, queueId, {
      kind: 'comment',
      url: 'https://www.facebook.com/@u/post/abc/reply/1',
      publishedAtInput: '2026-09-10T15:00',
    })

    const [row] = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    // The free text AND the resolved affiliate link, exactly as composeCommentBlocks
    // builds it — a stored half-comment would be a worse record than none.
    expect(row?.commentText).toBe('Teks komentar\n\nSerum Glowing: https://aff.shopee/serum')
  })

  it('leaves the captured comment alone when the draft is edited afterwards', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://www.facebook.com/@u/post/abc',
      publishedAtInput: '2026-09-10T14:30',
    })
    await recordManualStage(db, queueId, {
      kind: 'comment',
      url: 'https://www.facebook.com/@u/post/abc/reply/1',
      publishedAtInput: '2026-09-10T15:00',
    })

    // The draft is deliberately editable after a post goes out (2026-09-24).
    await db
      .update(autoSchedulePublications)
      .set({ commentText: 'Teks yang hanya berlaku untuk unggahan BERIKUTNYA' })
      .where(eq(autoSchedulePublications.contentId, contentId))

    const [row] = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    expect(row?.commentText).toContain('Teks komentar')
    expect(row?.commentText).not.toContain('BERIKUTNYA')
  })

  it('records method=manual for a hand-posted publication', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://www.facebook.com/@u/post/abc',
      publishedAtInput: '2026-09-10T14:30',
    })

    const [row] = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    expect(row?.method).toBe('manual')
    // A main post alone leaves the comment column null, not empty: null is the
    // honest "this publication has no comment", which an empty string cannot say.
    expect(row?.commentText).toBeNull()
  })
})

/**
 * The queue row mirrors the stages so the left pane's counters agree with the
 * right pane's stepper. Without this sync a fully recorded target still counts
 * as "Menunggu", and the queue looks like it owes work it no longer owes.
 */
describe('recordManualStage — queue status mirror', () => {
  it('leaves the row pending while its comment stage is still owed', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://www.facebook.com/@u/post/abc',
      publishedAtInput: '2026-09-10T14:30',
    })

    // Partly done is outstanding work, not finished work: the row still owes a
    // comment, so calling it completed would hide it from the queue.
    expect(await queueStatus(db, queueId)).toBe('progress')
  })

  it('marks the row completed once every stage is recorded', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'facebook')
    await seedPublicationWithLinks(db, contentId)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://www.facebook.com/@u/post/abc',
      publishedAtInput: '2026-09-10T14:30',
    })
    await recordManualStage(db, queueId, {
      kind: 'comment',
      url: 'https://www.facebook.com/@u/post/abc/reply/1',
      publishedAtInput: '2026-09-10T15:00',
    })

    expect(await queueStatus(db, queueId)).toBe('completed')
  })

  it('completes a Shopee row in one step — the cart closes with its main post', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db, 'shopee')
    await seedPublicationWithLinks(db, contentId)

    await recordManualStage(db, queueId, {
      kind: 'main',
      url: 'https://shopee.co.id/product/1',
      publishedAtInput: '2026-09-10T14:30',
      cartConfirmed: true,
    })

    // Shopee owes no comment, so one recording is the whole job.
    expect(await queueStatus(db, queueId)).toBe('completed')
  })
})
