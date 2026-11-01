import { describe, expect, it, vi } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import type { AutomateToolStageClient } from '@/lib/automate-tools/types'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  contentProducts,
  productAffiliateLinks,
  products,
  publicationAttempts,
} from '@/db/schema'
import { upsertQueueRows } from '@/lib/api-auto-schedule'
import { ensureStages, getStage } from '@/lib/publication-stages'
import {
  availabilityForRow,
  claimStage,
  reconcileFromResponse,
  startAutoMain,
} from '@/lib/publication-dispatch'
import { computeOverallStatus } from '@/lib/publication-status'

/**
 * The dispatch path is where a retry can silently duplicate a real post, so
 * these tests count provider calls. Every failure mode below once existed as a
 * plausible shortcut: retry on timeout, reset on missing rows, or mark a post
 * complete without a URL.
 */

type Db = Awaited<ReturnType<typeof createTestDb>>

interface Target {
  contentId: string
  queueId: string
  productId: string
  accountId: string
}

async function seedTarget(db: Db, platform = 'facebook'): Promise<Target> {
  const contentId = nanoid()
  await db.insert(contents).values({ id: contentId, filename: `pic-${contentId}.jpg` })
  const accountId = nanoid()
  await db.insert(accounts).values({
    id: accountId,
    platform,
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
  // Linked through contentProducts, not just inserted: link resolution reads the
  // Content's featured list, so a product nobody featured would make the
  // missing-link check vacuously pass.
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
  await db.insert(autoSchedulePublications).values({
    id: nanoid(),
    contentId,
    caption: 'Caption bersama',
    commentText: 'Komentar',
    revision: 3,
  })
  await upsertQueueRows(db, [
    {
      contentId,
      platform: platform as 'facebook',
      accountId,
      caption: 'Caption bersama',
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
  return { contentId, queueId, productId, accountId }
}

function client(overrides: Partial<AutomateToolStageClient> = {}): AutomateToolStageClient & { calls: unknown[] } {
  const calls: unknown[] = []
  return {
    calls,
    async submitMain(input: unknown) {
      calls.push(input)
      return { kind: 'accepted' as const, postId: 'post-1' }
    },
    async fetchState() {
      return null
    },
    ...overrides,
  }
}

describe('claimStage', () => {
  it('lets one caller through and refuses the second', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)

    const first = await claimStage(db, queueId, 'main')
    const second = await claimStage(db, queueId, 'main')

    expect(first.ok).toBe(true)
    expect(second.ok).toBe(false)
  })

  it('refuses to claim a stage that is already complete', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    await db
      .update(autoScheduleStages)
      .set({ status: 'completed' })
      .where(eq(autoScheduleStages.queueId, queueId))

    const attempt = await claimStage(db, queueId, 'main')

    expect(attempt.ok).toBe(false)
  })
})

describe('startAutoMain', () => {
  it('refuses a missing or past schedule without claiming or calling the provider', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    const engine = client()
    const missing = await startAutoMain(db, queueId, { client: engine, automateToolConfigured: true, scheduledAt: '' })
    const past = await startAutoMain(db, queueId, { client: engine, automateToolConfigured: true, scheduledAt: '2020-01-01T00:00:00Z' })
    expect(missing.ok).toBe(false)
    expect(past.ok).toBe(false)
    expect(engine.calls).toHaveLength(0)
    expect((await getStage(db, queueId, 'main'))?.status).toBe('pending')
  })

  it('sends exactly one post and marks the stage in flight', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    const engine = client()

    const result = await startAutoMain(db, queueId, { client: engine, automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })

    expect(result.ok).toBe(true)
    expect(engine.calls).toHaveLength(1)
    const stage = await getStage(db, queueId, 'main')
    expect(stage?.status).toBe('progress')
    expect(stage?.externalId).toBe('post-1')
    expect(stage?.scheduledAt).toBe('2099-11-03T12:30:00.000Z')
    expect(engine.calls[0]).toMatchObject({ scheduledAt: '2099-11-03T12:30:00.000Z' })
  })

  it('sends the current copy and leaves the draft editable (2026-09-24)', async () => {
    // Was: `expect(draft?.lockedAt).not.toBeNull()` — the dispatch used to freeze
    // the copy. Nothing is frozen now, so a draft stays editable after the post
    // goes out; this pins that the lock is NOT taken here.
    const db = await createTestDb()
    const { contentId, queueId } = await seedTarget(db)
    const engine = client()

    const result = await startAutoMain(db, queueId, { client: engine, automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })

    expect(result.ok).toBe(true)
    const [draft] = await db
      .select()
      .from(autoSchedulePublications)
      .where(eq(autoSchedulePublications.contentId, contentId))
      .limit(1)
    expect(draft?.lockedAt).toBeNull()
    expect(draft?.snapshot).toBeNull()
  })

  it('allows a new future schedule only after a confirmed failed attempt', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    const failed = client({ async submitMain() { throw new Error('provider refused') } })
    await startAutoMain(db, queueId, { client: failed, automateToolConfigured: true, scheduledAt: '2099-11-03T12:30:00.000Z' })
    const retry = await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true, scheduledAt: '2099-11-04T12:30:00.000Z' })
    expect(retry.ok).toBe(true)
    expect((await getStage(db, queueId, 'main'))?.scheduledAt).toBe('2099-11-04T12:30:00.000Z')
    const blocked = client()
    const duplicate = await startAutoMain(db, queueId, { client: blocked, automateToolConfigured: true, scheduledAt: '2099-11-05T12:30:00.000Z' })
    expect(duplicate.ok).toBe(false)
    expect(blocked.calls).toHaveLength(0)
    expect((await getStage(db, queueId, 'main'))?.scheduledAt).toBe('2099-11-04T12:30:00.000Z')
  })

  it('refuses to dispatch when the account is not connected', async () => {
    const db = await createTestDb()
    const { queueId, accountId } = await seedTarget(db)
    await db.update(accounts).set({ postnifyStatus: 'unknown' }).where(eq(accounts.id, accountId))
    const engine = client()

    const result = await startAutoMain(db, queueId, { client: engine, automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })

    // A single provider call here would be a real post to an unverified account.
    expect(result.ok).toBe(false)
    expect(engine.calls).toHaveLength(0)
  })

  it('never calls the provider for Shopee', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db, 'shopee')
    const engine = client()

    const result = await startAutoMain(db, queueId, { client: engine, automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })

    expect(result.ok).toBe(false)
    expect(engine.calls).toHaveLength(0)
  })

  it('records an uncertain outcome instead of retryable failure when the request times out', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    const engine = client({
      async submitMain() {
        const error = new Error('timeout')
        ;(error as Error & { uncertain?: boolean }).uncertain = true
        throw error
      },
    })

    const result = await startAutoMain(db, queueId, { client: engine, automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })
    const stage = await getStage(db, queueId, 'main')

    // Unknown, not failed: the post may well be out, and a retry here would
    // publish it twice.
    expect(result.ok).toBe(false)
    expect(stage?.status).toBe('unknown')
  })

  it('rejects a stale draft revision rather than publishing older copy', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    const engine = client()

    const result = await startAutoMain(db, queueId, {
      client: engine,
      automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z',
      expectedRevision: 99,
    })

    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/sudah berubah/i)
    expect(engine.calls).toHaveLength(0)
  })

  it('refuses when a product has no affiliate link, rather than substituting the direct one', async () => {
    const db = await createTestDb()
    const { queueId, productId } = await seedTarget(db)
    await db.delete(productAffiliateLinks).where(eq(productAffiliateLinks.productId, productId))
    const engine = client()

    const result = await startAutoMain(db, queueId, { client: engine, automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })

    expect(result.ok).toBe(false)
    expect(engine.calls).toHaveLength(0)
  })
})

describe('reconcileFromResponse', () => {
  it('records a confirmed provider rejection even before the scheduled time', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true, scheduledAt: '2099-11-03T12:30:00.000Z' })
    const result = await reconcileFromResponse(db, queueId, { kind: 'failed', url: null, publishedAt: null })
    expect(result.kind).toBe('failed')
    expect((await getStage(db, queueId, 'main'))?.status).toBe('failed')
  })

  it('keeps an accepted future schedule in progress while the provider reports queued', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true, scheduledAt: '2099-11-03T12:30:00.000Z' })
    const result = await reconcileFromResponse(db, queueId, { kind: 'queued', url: null, publishedAt: null })
    expect(result.kind).toBe('progress')
    expect((await getStage(db, queueId, 'main'))?.status).toBe('progress')
  })

  it('completes the main post only with a URL, leaving the comment pending', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })

    const result = await reconcileFromResponse(db, queueId, {
      kind: 'published',
      url: 'https://www.threads.com/@u/post/abc',
      publishedAt: '2026-09-10T07:30:00.000Z',
    })

    const main = await getStage(db, queueId, 'main')
    const comment = await getStage(db, queueId, 'comment')

    expect(result.kind).toBe('completed')
    expect(main?.status).toBe('completed')
    expect(main?.resultUrl).toBe('https://www.threads.com/@u/post/abc')
    expect(comment?.status).toBe('pending')
  })

  it('holds as in-flight when the post is published but has no URL yet', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })

    await reconcileFromResponse(db, queueId, { kind: 'published', url: null, publishedAt: null })

    const main = await getStage(db, queueId, 'main')
    // Completing here would put an Unggahan row without a link.
    expect(main?.status).toBe('progress')
  })

  it('does not overwrite a manual correction with a late provider response', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })
    await db
      .update(autoScheduleStages)
      .set({ status: 'completed', method: 'manual', resultUrl: 'https://manual.example/post' })
      .where(eq(autoScheduleStages.queueId, queueId))

    await reconcileFromResponse(db, queueId, {
      kind: 'published',
      url: 'https://www.threads.com/@u/post/late',
      publishedAt: '2026-09-10T07:30:00.000Z',
    })

    const main = await getStage(db, queueId, 'main')
    expect(main?.resultUrl).toBe('https://manual.example/post')
    expect(main?.method).toBe('manual')
  })
})

/**
 * The stage row can only hold the LAST attempt, so these pin the one thing that
 * makes history survive a retry: every failure leaves its own row behind, and
 * none of them is erased by the attempt after it.
 */
describe('publication attempt log', () => {
  async function attemptsFor(db: Db, queueId: string) {
    return db
      .select()
      .from(publicationAttempts)
      .where(eq(publicationAttempts.queueId, queueId))
  }

  it('records each failure separately when a dispatch is retried', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    const fail = client({
      async submitMain() {
        throw new Error('provider menolak')
      },
    })

    await startAutoMain(db, queueId, { client: fail, automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })
    await startAutoMain(db, queueId, { client: fail, automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })

    const log = await attemptsFor(db, queueId)
    expect(log).toHaveLength(2)
    expect(log.map((a) => a.attemptNumber).sort()).toEqual([1, 2])
    // The stage's own failure columns can only show the latest; the log is the
    // reason the first failure is still answerable at all.
    expect(log[0]?.failureMessage).toBe('provider menolak')
  })

  it('keeps earlier failures after a later attempt succeeds', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    const fail = client({
      async submitMain() {
        throw new Error('ditolak')
      },
    })
    await startAutoMain(db, queueId, { client: fail, automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })
    await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })

    const stage = await getStage(db, queueId, 'main')
    expect(stage?.status).toBe('progress')
    // The successful claim wiped the stage's failure columns — the log is what
    // still answers "gagal berapa kali sebelum berhasil".
    expect(stage?.failureMessage).toBeNull()
    expect(await attemptsFor(db, queueId)).toHaveLength(1)
  })

  it('logs an uncertain dispatch, since it is a failure the operator must see', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    const engine = client({
      async submitMain() {
        const error = new Error('timeout')
        ;(error as Error & { uncertain?: boolean }).uncertain = true
        throw error
      },
    })

    await startAutoMain(db, queueId, { client: engine, automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })

    const log = await attemptsFor(db, queueId)
    expect(log).toHaveLength(1)
    expect(log[0]?.failureCode).toBe('uncertain_dispatch')
  })

  it('records a late provider rejection against the attempt that claimed the stage', async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2099-11-02T12:30:00.000Z'))
      const db = await createTestDb()
      const { queueId } = await seedTarget(db)
      await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true,
        scheduledAt: '2099-11-03T12:30:00.000Z' })

      vi.setSystemTime(new Date('2099-11-04T12:30:00.000Z'))
      await reconcileFromResponse(db, queueId, {
        kind: 'failed',
        url: null,
        publishedAt: null,
        message: 'kiriman ditolak oleh mesin posting',
      })

      const log = await attemptsFor(db, queueId)
      expect(log).toHaveLength(1)
      expect(log[0]?.failureCode).toBe('provider_failed')
      expect(log[0]?.failureMessage).toBe('kiriman ditolak oleh mesin posting')
      // The dispatch itself succeeded, so this is attempt 1 that the provider
      // later rejected — not a second dispatch.
      expect(log[0]?.attemptNumber).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('records nothing when a dispatch succeeds first time', async () => {
    const db = await createTestDb()
    const { queueId } = await seedTarget(db)
    await startAutoMain(db, queueId, { client: client(), automateToolConfigured: true,
      scheduledAt: '2099-11-03T12:30:00.000Z' })
    expect(await attemptsFor(db, queueId)).toHaveLength(0)
  })
})

describe('computeOverallStatus', () => {
  it('keeps a row in progress while its comment is still owed', () => {
    // The legacy four-state projection: main done is NOT row done any more.
    expect(computeOverallStatus(['main', 'comment'], [
      { kind: 'main', status: 'completed' },
      { kind: 'comment', status: 'pending' },
    ])).toBe('progress')
  })

  it('marks the row failed when the main post itself failed', () => {
    expect(computeOverallStatus(['main', 'comment'], [
      { kind: 'main', status: 'failed' },
      { kind: 'comment', status: 'pending' },
    ])).toBe('failed')
  })

  it('completes Shopee on its main post alone', () => {
    // Shopee owes one step. A legacy cart stage may still be in the database and
    // is filtered out by `kinds`, so it can never hold the row open.
    expect(computeOverallStatus(['main'], [
      { kind: 'cart', status: 'pending' },
      { kind: 'main', status: 'completed' },
    ])).toBe('completed')
  })
})

describe('availabilityForRow with a real row', () => {
  it('turns green only for a verified connection', async () => {
    const db = await createTestDb()
    const { queueId, accountId } = await seedTarget(db)
    const [row] = await db.select().from(autoScheduleQueue).where(eq(autoScheduleQueue.id, queueId)).limit(1)

    const ready = availabilityForRow(
      {
        platform: 'facebook',
        accountId,
        status: row?.status ?? 'pending',
        integrationId: 'int-1',
        connectionStatus: 'connected',
        integrationPlatform: 'facebook',
      },
      true,
    )
    expect(ready.ready).toBe(true)

    const broken = availabilityForRow(
      {
        platform: 'facebook',
        accountId,
        status: row?.status ?? 'pending',
        integrationId: 'int-1',
        connectionStatus: 'broken',
        integrationPlatform: 'facebook',
      },
      true,
    )
    expect(broken.ready).toBe(false)
  })
})
