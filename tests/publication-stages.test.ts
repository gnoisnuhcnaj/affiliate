import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, contents } from '@/db/schema'
import { eq } from 'drizzle-orm'
import {
  activeStepIndex,
  blockedStepSubtitle,
  doneStepSubtitle,
  ensureStages,
  getStage,
  listStages,
  overallLabel,
  stagesForPlatform,
  stepState,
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

/**
 * How one step renders. Extracted to the pure module so it CAN be tested — a
 * rule that lives in a client component cannot be reached by this repo's test
 * run at all.
 */
describe('stepState', () => {
  const stage = (status: StageRecord['status'], method: StageRecord['method']) =>
    ({ status, method }) as Pick<StageRecord, 'status' | 'method'>

  it('reads a completed stage as completed', () => {
    expect(stepState(stage('completed', 'auto'), false).completed).toBe(true)
  })

  it('reads both in-flight statuses as loading', () => {
    // The two names the engine uses while work is out: `submitting` is the
    // moment of dispatch, `progress` is everything after it. Both must show the
    // spinner, or the step goes blank in the middle of a run.
    expect(stepState(stage('submitting', 'auto'), false).loading).toBe(true)
    expect(stepState(stage('progress', 'auto'), false).loading).toBe(true)
  })

  it('marks an AUTOMATIC failure as failed — the retryable case', () => {
    expect(stepState(stage('failed', 'auto'), false).failed).toBe(true)
  })

  it('does NOT mark a MANUAL failure as failed', () => {
    // "Gagal auto, coba lagi" points at retrying the engine, which is not what
    // a failed manual recording needs — the operator has to fix what they
    // typed. It keeps the ordinary rendering and states its own reason.
    expect(stepState(stage('failed', 'manual'), false).failed).toBe(false)
    expect(stepState(stage('failed', null), false).failed).toBe(false)
  })

  it('treats a missing stage as neither done, running, nor failed', () => {
    const s = stepState(undefined, false)
    expect([s.completed, s.loading, s.failed]).toEqual([false, false, false])
  })

  it('passes isLast through, which drives the trailing padding', () => {
    expect(stepState(stage('pending', null), true).isLast).toBe(true)
    expect(stepState(stage('pending', null), false).isLast).toBe(false)
  })

  it('never reports a failed step as completed or loading', () => {
    // The three are mutually exclusive: `failed` wins the state machine, so a
    // stale flag from a previous attempt must not keep the step green or spin.
    const s = stepState(stage('failed', 'auto'), false)
    expect(s.completed).toBe(false)
    expect(s.loading).toBe(false)
  })
})

/**
 * What a step says when its row has NO queue row and the step is not done.
 *
 * Such a row carries no stage records — only the Unggahan and whether the Akun
 * that posted it is archived. This is the 002-C case: its Threads Akun was
 * archived before the Content's TikTok Unggahan was recorded, so no queue row
 * was ever built and the comment step has no button at all.
 */
describe('blockedStepSubtitle', () => {
  it('says the step is blocked when the Akun is archived', () => {
    // "Menunggu" would promise a turn that never comes — the identity that
    // would do the work no longer exists.
    expect(blockedStepSubtitle(true)).toBe('Tidak bisa dilanjutkan — akunnya sudah diarsipkan')
  })

  it('still says "Menunggu" when the Akun is live', () => {
    // Nothing is wrong here: the work is simply not done yet, and a live Akun
    // means it genuinely can still happen.
    expect(blockedStepSubtitle(false)).toBe('Menunggu')
  })

  it('never claims the step is waiting for a retired Akun', () => {
    // The whole point of the wording: an archived Akun and a live one must not
    // read the same, or the operator waits for something that cannot arrive.
    expect(blockedStepSubtitle(true)).not.toContain('Menunggu')
  })
})

/**
 * What a DONE step says on a row with no queue row.
 *
 * One line shape, whatever precision the Unggahan was recorded at: the queue
 * rows' steps and these must not disagree, and they did — a short month here
 * against a long one there, and a missing clock on every day-only record
 * (reported 2026-09-27). The long month is pinned because it is the other half
 * of that disagreement: `formatWibStamp` is what both now call.
 */
describe('doneStepSubtitle', () => {
  it('shows the clock when the record has one', () => {
    // 13:00Z is 20.00 WIB. Pinned so a timezone regression cannot pass silently.
    expect(doneStepSubtitle('2026-09-10T13:00:00.000Z')).toBe('10 September 2026, 20.00')
  })

  it('reads the same as the queue rows when the record has no clock', () => {
    // A day-only value is a date at midnight WIB. It renders a clock, because
    // the operator asked every completed step to read the same way and the
    // mixed column was the thing being reported — so 00.00, the first minute of
    // the day, rather than the 07.00 that `new Date('2026-08-30')` would reach
    // through its UTC assumption.
    expect(doneStepSubtitle('2026-08-30')).toBe('30 Agustus 2026, 00.00')
  })

  it('never loses the clock on a day-only record', () => {
    for (const day of ['2026-01-01', '2026-06-15', '2026-12-31']) {
      expect(doneStepSubtitle(day)).toMatch(/\d{2}\.\d{2}$/)
    }
  })

  it('refuses a value it cannot read, rather than printing NaN', () => {
    expect(doneStepSubtitle('bukan tanggal')).toBe('—')
  })
})
