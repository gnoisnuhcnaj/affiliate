import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, contents } from '@/db/schema'
import { eq } from 'drizzle-orm'
import {
  activeStepIndex,
  blockedStepSubtitle,
  DRAFT_FIELD_MESSAGE,
  doneStepSubtitle,
  draftFieldProblem,
  ensureStages,
  getStage,
  listStages,
  overallLabel,
  stageBlockedReason,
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
 * What stops a caption or Komentar from being emptied after being written.
 *
 * The asymmetry is the whole rule and is easy to break by accident: an EMPTY
 * field is fine on a draft that was never written, and fatal on one that was.
 * Both cases pass the same value to a naive "is it blank?" check, which is why
 * `hadText` is a separate argument rather than something read off `value`.
 */
describe('draftFieldProblem', () => {
  const wrote = 'Racun! Tas Selempang ada di shopee'

  it('lets a never-written draft be empty', () => {
    // Opening a Content before writing anything is the normal first move; a
    // check that demanded text here would block the panel's whole purpose.
    expect(draftFieldProblem('', '')).toBeNull()
    expect(draftFieldProblem('   ', '  ')).toBeNull()
  })

  it('refuses a field that was written and then emptied', () => {
    expect(draftFieldProblem('', wrote)).toBe('kosong')
    expect(draftFieldProblem('   \n  ', wrote)).toBe('kosong')
  })

  it('refuses a value under the floor, and accepts exactly the floor', () => {
    expect(draftFieldProblem('abc', wrote)).toBe('terlalu pendek')
    expect(draftFieldProblem('abcd', wrote)).toBe('terlalu pendek')
    expect(draftFieldProblem('abcde', wrote)).toBeNull()
  })

  it('measures the trimmed value, so trailing spaces are not characters', () => {
    // "abc   " is five characters and one word, not a caption.
    expect(draftFieldProblem('abc   ', wrote)).toBe('terlalu pendek')
    expect(draftFieldProblem('  abcde  ', wrote)).toBeNull()
  })

  it('lets a short value stand on a draft that was never filled', () => {
    // The floor is about not destroying work. Nothing is being destroyed by
    // typing three characters into an empty draft.
    expect(draftFieldProblem('abc', '')).toBe('terlalu pendek')
  })

  it('accepts a long value, and a rewrite of a long one', () => {
    expect(draftFieldProblem('a much longer caption than before', wrote)).toBeNull()
    expect(draftFieldProblem('pendek', 'pendek')).toBeNull()
  })

  it('has a sentence for every failure it can report', () => {
    // The two problems are the whole return type. A new one added to the union
    // without a sentence here would render `undefined` under the field.
    for (const problem of ['kosong', 'terlalu pendek'] as const) {
      expect(DRAFT_FIELD_MESSAGE[problem]).toBeTruthy()
    }
  })
})

/**
 * Why a step's Post button is inert — the wording the operator reads.
 *
 * The exact strings are pinned, not the behaviour around them: these ARE the
 * sentences shown in the tooltip, and a reworded tooltip that still disables
 * the button the same way is a change someone asked for or did not.
 */
describe('stageBlockedReason', () => {
  const both = { captionReady: false, commentReady: false, mainCompleted: false, isTwoStage: true }

  describe('the Posting step', () => {
    it('names both fields when neither is written', () => {
      expect(stageBlockedReason('main', both)).toBe('Isi Caption & Komentar dulu')
    })

    it('names only the caption when only the comment is missing', () => {
      expect(stageBlockedReason('main', { ...both, captionReady: true })).toBe('Isi Komentar dulu')
    })

    it('names only the caption when the comment is already written', () => {
      // Both-named was offered for this case and turned down: the caption is a
      // long field the operator can see is filled, so a sentence telling them
      // to fill it reads as the button being broken.
      expect(stageBlockedReason('main', { ...both, commentReady: true })).toBe('Isi Caption dulu')
    })

    it('opens once both are written', () => {
      expect(
        stageBlockedReason('main', { ...both, captionReady: true, commentReady: true }),
      ).toBeNull()
    })
  })

  describe('the Comment step', () => {
    it('asks for the post first, whatever else is missing', () => {
      // Order of work beats order of fields: there is nothing to hang a
      // comment on until the post is out.
      expect(stageBlockedReason('comment', { ...both, captionReady: true, commentReady: true })).toBe(
        'Lakukan Posting Dulu',
      )
    })

    it('asks for the comment once the post is out but the text is missing', () => {
      expect(stageBlockedReason('comment', { ...both, captionReady: true, mainCompleted: true })).toBe(
        'Isi Komentar dulu',
      )
    })

    it('never mentions the caption — the post already carries it', () => {
      // The caption was required at the Posting step, so by the time a comment
      // can be recorded the text is written. Asking for it again would be a
      // dead end.
      expect(
        stageBlockedReason('comment', {
          captionReady: false,
          commentReady: false,
          mainCompleted: true,
          isTwoStage: true,
        }),
      ).toBe('Isi Komentar dulu')
    })

    it('opens when the post is out and the comment is written', () => {
      expect(
        stageBlockedReason('comment', { ...both, captionReady: true, commentReady: true, mainCompleted: true }),
      ).toBeNull()
    })

    it('ignores the gate of the step it is asked about', () => {
      // The 008-S bug, pinned where it can be seen. The comment step asks
      // whether the POST is out, and the answer it must act on is `mainCompleted`
      // alone. A caller that passed "is the comment step itself done" instead
      // handed it `false` for every comment row whose post was already recorded
      // — producing "Lakukan Posting Dulu" on a posting that had a live URL.
      // Two different questions, and the gate must only ever see the first.
      const commentOnFinishedPost = {
        captionReady: true,
        commentReady: false,
        mainCompleted: true,
        isTwoStage: true,
      }
      expect(stageBlockedReason('comment', commentOnFinishedPost)).toBe('Isi Komentar dulu')
      expect(stageBlockedReason('comment', { ...commentOnFinishedPost, commentReady: true })).toBeNull()
      // The stage's OWN incompleteness is what the row above now reports, and it
      // is not a reason to re-post: the same facts with the post unfinished is
      // the only case that asks for the post at all.
      expect(stageBlockedReason('comment', { ...commentOnFinishedPost, mainCompleted: false })).toBe(
        'Lakukan Posting Dulu',
      )
    })
  })

  describe('a platform that owes no comment (Shopee)', () => {
    const shopee = { captionReady: false, commentReady: false, mainCompleted: false, isTwoStage: false }

    it('never names a comment it has no step for', () => {
      // CONTEXT.md: Shopee's product goes in the cart, not a comment. Asking
      // for one would name a field that does not exist on its row.
      expect(stageBlockedReason('main', shopee)).toBe('Isi Caption dulu')
      expect(stageBlockedReason('main', { ...shopee, commentReady: false, captionReady: true })).toBeNull()
    })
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
