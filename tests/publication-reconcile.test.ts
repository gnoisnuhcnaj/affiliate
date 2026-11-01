import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  contents,
  contentProducts,
  productAffiliateLinks,
  products,
  unggahans,
} from '@/db/schema'
import { upsertQueueRows } from '@/lib/api-auto-schedule'
import { ensureStages, getStage } from '@/lib/publication-stages'
import { startAutoMain } from '@/lib/publication-dispatch'
import type { AutomateToolStageClient } from '@/lib/automate-tools/types'
import { reconcileInFlight } from '@/lib/publication-reconcile'

/**
 * Reconciliation is where a timeout either becomes a duplicate post or is
 * correctly recognised as a post that already went out.
 */

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedTarget(db: Db): Promise<{ contentId: string; queueId: string }> {
  const contentId = nanoid()
  await db.insert(contents).values({ id: contentId, filename: `pic-${contentId}.jpg` })
  const accountId = nanoid()
  await db.insert(accounts).values({
    id: accountId,
    platform: 'facebook',
    username: `u-${accountId}`,
    postnifyIntegrationId: 'int-1',
    postnifyStatus: 'connected',
  })
  const productId = nanoid()
  await db.insert(products).values({
    id: productId,
    name: 'Serum Glowing',
    brand: 'Livou',
    picName: 'PIC',
    photoFilename: `p-${productId}.jpg`,
    shopeeLink: 'https://shopee.co.id/direct',
  })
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
  const affiliateId = nanoid()
  await db.insert(accounts).values({ id: affiliateId, platform: 'shopee', username: `aff-${affiliateId}` })
  await db.insert(productAffiliateLinks).values({
    id: nanoid(),
    productId,
    affiliateAccountId: affiliateId,
    platform: 'shopee',
    link: 'https://aff.shopee/serum',
  })
  // The shared draft must exist: dispatch refuses to publish copy it cannot
  // lock, and asserting that separately is the only way a refusal here would
  // not masquerade as "the post is still in flight".
  await db.insert(autoSchedulePublications).values({
    id: nanoid(),
    contentId,
    caption: 'Caption bersama',
    commentText: 'Komentar',
    revision: 1,
  })
  await upsertQueueRows(db, [
    {
      contentId,
      platform: 'facebook',
      accountId,
      caption: 'Caption',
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
  await ensureStages(db, queueId, 'facebook')
  return { contentId, queueId }
}

function client(): AutomateToolStageClient {
  return {
    async submitMain() {
      return { kind: 'accepted', postId: 'post-1' }
    },
    async fetchState() {
      return null
    },
  }
}

describe('reconcileInFlight', () => {
  it('completes a post the engine reports as published and creates its Unggahan once', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db)
    const started = await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })
    expect(started.ok).toBe(true)

    await reconcileInFlight(db, {
      async submitMain() {
        return { kind: 'accepted', postId: 'x' }
      },
      async fetchState() {
        return { status: 'published', releaseUrl: 'https://www.threads.com/@u/post/abc', publishedAt: '2026-09-10T07:30:00.000Z' }
      },
    })
    // A second pass must not mint a second publication for one post.
    await reconcileInFlight(db, {
      async submitMain() {
        return { kind: 'accepted', postId: 'x' }
      },
      async fetchState() {
        return { status: 'published', releaseUrl: 'https://www.threads.com/@u/post/abc', publishedAt: '2026-09-10T07:30:00.000Z' }
      },
    })

    const main = await getStage(db, queueId, 'main')
    expect(main?.status).toBe('completed')
    const created = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    expect(created).toHaveLength(1)
  })

  it('stamps method=auto on the Unggahan the engine produced', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db)
    await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })

    await reconcileInFlight(db, {
      async submitMain() {
        return { kind: 'accepted', postId: 'x' }
      },
      async fetchState() {
        return { status: 'published', releaseUrl: 'https://www.threads.com/@u/post/abc', publishedAt: '2026-09-10T07:30:00.000Z' }
      },
    })

    // Stamped on the Unggahan itself, not derived from a join with the queue row:
    // that row is a work item which can be pruned, and the publication is not.
    const [row] = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    expect(row?.method).toBe('auto')
  })

  it('leaves a post in flight when the engine has no URL yet', async () => {
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db)
    const started = await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })
    expect(started.ok).toBe(true)

    await reconcileInFlight(db, {
      async submitMain() {
        return { kind: 'accepted', postId: 'x' }
      },
      async fetchState() {
        return { status: 'published', releaseUrl: null, publishedAt: null }
      },
    })

    const main = await getStage(db, queueId, 'main')
    expect(main?.status).toBe('progress')
    const created = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
    expect(created).toHaveLength(0)
  })

  it('does not mark a row failed when the engine simply cannot find the post yet', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    const started = await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })
    expect(started.ok).toBe(true)

    await reconcileInFlight(db, {
      async submitMain() {
        return { kind: 'accepted', postId: 'x' }
      },
      async fetchState() {
        return null
      },
    })

    const main = await getStage(db, queueId, 'main')
    // A missing row is eventual consistency, not rejection.
    expect(main?.status).toBe('progress')
  })

  it('keeps other rows reconciling when one engine read throws', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    const started = await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })
    expect(started.ok).toBe(true)

    const outcomes = await reconcileInFlight(db, {
      async submitMain() {
        return { kind: 'accepted', postId: 'x' }
      },
      async fetchState() {
        throw new Error('network down')
      },
    })

    expect(outcomes[0]?.result).toBe('skipped')
    const main = await getStage(db, queueId, 'main')
    expect(main?.status).toBe('progress')
  })
})
