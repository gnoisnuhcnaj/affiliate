import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, contents } from '@/db/schema'
import { eq } from 'drizzle-orm'
import {
  activeStepIndex,
  ensureStages,
  getStage,
  listStages,
  overallLabel,
  stagesForPlatform,
  type StageRecord,
} from '@/lib/publication-stages'
import { upsertQueueRows } from '@/lib/api-auto-schedule'

/**
 * Stages exist because one status per row could not say "the post is out but
 * its comment is not". These tests pin that, and pin that a partially finished
 * target never renders as finished.
 */

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedQueueRow(db: Db, platform: string): Promise<string> {
  const contentId = nanoid()
  await db.insert(contents).values({ id: contentId, filename: `pic-${contentId}.jpg` })
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, platform, username: `user-${accountId}` })
  await upsertQueueRows(db, [
    {
      contentId,
      platform: platform as 'threads',
      accountId,
      caption: 'caption',
      productIds: [],
      scheduledFor: '2026-09-10',
      status: 'pending',
      externalPostId: null,
      publishedUrl: null,
      failureReason: null,
    },
  ])
  return contentId
}

async function queueIdFor(db: Db, contentId: string): Promise<string> {
  const [row] = await db.select().from(autoScheduleQueue).where(eq(autoScheduleQueue.contentId, contentId)).limit(1)
  return String(row?.id)
}

function stage(kind: string, status: string): StageRecord {
  return {
    id: `s-${kind}`,
    queueId: 'q',
    kind: kind as StageRecord['kind'],
    status: status as StageRecord['status'],
    method: null,
    resultUrl: null,
    resultAt: null,
    timePrecision: null,
    externalId: null,
    attemptToken: null,
    attemptNumber: 0,
    failureCode: null,
    failureMessage: null,
    cartConfirmed: null,
  }
}

describe('stagesForPlatform', () => {
  it('gives Threads and Facebook a post-then-comment pair', () => {
    expect(stagesForPlatform('threads')).toEqual(['main', 'comment'])
    expect(stagesForPlatform('facebook')).toEqual(['main', 'comment'])
  })

  it('gives Shopee a single step and never a comment or a cart', () => {
    expect(stagesForPlatform('shopee')).toEqual(['main'])
    expect(stagesForPlatform('shopee')).not.toContain('comment')
    // The cart is a precondition of the main post, not a step of its own.
    expect(stagesForPlatform('shopee')).not.toContain('cart')
  })
})

describe('ensureStages', () => {
  it('creates the stages once and is safe to call repeatedly', async () => {
    const db = await createTestDb()
    const contentId = await seedQueueRow(db, 'threads')
    const queueId = await queueIdFor(db, contentId)

    const first = await ensureStages(db, queueId, 'threads')
    const second = await ensureStages(db, queueId, 'threads')

    expect(first.map((s) => s.kind)).toEqual(['main', 'comment'])
    expect(second).toHaveLength(2)
  })

  it('gives Shopee exactly one stage — no comment and no separate cart', async () => {
    const db = await createTestDb()
    const contentId = await seedQueueRow(db, 'shopee')
    const queueId = await queueIdFor(db, contentId)

    const stages = await ensureStages(db, queueId, 'shopee')

    expect(stages.map((s) => s.kind)).toEqual(['main'])
    expect(await getStage(db, queueId, 'comment')).toBeNull()
    expect(await getStage(db, queueId, 'cart')).toBeNull()
  })
})

describe('overallLabel', () => {
  it('does not call a target done when the comment is still pending', () => {
    const label = overallLabel([stage('main', 'completed'), stage('comment', 'pending')])

    // This is the bug the old single-status model had: main done = row done.
    expect(label.tone).toBe('partial')
    expect(label.label).toContain('komentar menunggu')
  })

  it('reports a failed comment separately from a published main post', () => {
    const label = overallLabel([stage('main', 'completed'), stage('comment', 'failed')])

    expect(label.tone).toBe('failed')
    expect(label.label).toBe('Komentar gagal')
  })

  it('reports a failed main post as a failed post', () => {
    const label = overallLabel([stage('main', 'failed'), stage('comment', 'pending')])

    expect(label.label).toBe('Postingan gagal')
  })

  it('keeps an ambiguous outcome visible instead of implying failure', () => {
    const label = overallLabel([stage('main', 'unknown'), stage('comment', 'pending')])

    expect(label.tone).toBe('unknown')
    expect(label.label).toBe('Perlu diperiksa')
  })

  it('reads a Shopee row from its main post alone', () => {
    // A legacy cart stage may still exist in the database. It is not a step of
    // its own, so it must not hold the row open once the post is done.
    const pending = overallLabel([stage('cart', 'completed'), stage('main', 'pending')])
    const done = overallLabel([stage('cart', 'completed'), stage('main', 'completed')])

    expect(pending.tone).toBe('idle')
    expect(done.tone).toBe('done')
  })

  it('surfaces legacy rows that cannot prove their second stage', () => {
    const label = overallLabel([stage('main', 'completed'), stage('comment', 'legacy_unverified')])

    expect(label.tone).toBe('legacy')
  })
})

describe('activeStepIndex', () => {
  it('opens the first unfinished step, not the last clicked one', () => {
    const index = activeStepIndex([stage('main', 'completed'), stage('comment', 'pending')], 'threads')

    expect(index).toBe(2)
  })

  it('stays on the last step once everything is complete', () => {
    const index = activeStepIndex([stage('main', 'completed'), stage('comment', 'completed')], 'threads')

    expect(index).toBe(2)
  })

  it('opens the cart first for Shopee', () => {
    const index = activeStepIndex([stage('cart', 'pending'), stage('main', 'pending')], 'shopee')

    expect(index).toBe(1)
  })
})

describe('listStages', () => {
  it('returns nothing for an unknown queue row instead of throwing', async () => {
    const db = await createTestDb()

    expect(await listStages(db, [nanoid()])).toEqual([])
  })
})
