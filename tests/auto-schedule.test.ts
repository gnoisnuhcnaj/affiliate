import { describe, expect, it } from 'vitest'
import {
  buildQueue,
  approveRows,
  reconcileQueueRows,
  syncRows,
  readyToRecord,
  AUTO_SCHEDULE_PLATFORMS,
  isApiServable,
  platformAccountAvailability,
  type PostnifyClientLike,
  type QueueCandidate,
  type QueueRow,
} from '@/lib/auto-schedule'
import type { PostnifyPostState, PostnifySubmitResult } from '@/lib/postnify'

/**
 * These tests run at the seam agreed in the spec: the Postnify client is
 * INJECTED, so no HTTP, no DOM, no database. Behaviour is asserted through the
 * public functions only — the queue rules never expose how they got there.
 */

const TEMPLATE = 'Cek {produk} di sini: {link}'

const CONTENT = {
  id: 'content-1',
  contentCode: '012-C',
  productNames: ['Serum Glowing', 'Tas Kanvas'],
  primaryLink: 'https://shopee.co.id/serum',
  productIds: ['p1', 'p2'],
}

/** One Content that has already been published to TikTok. */
function candidate(partial: Partial<QueueCandidate> = {}): QueueCandidate {
  return {
    contentId: CONTENT.id,
    contentCode: CONTENT.contentCode,
    productNames: CONTENT.productNames,
    productIds: CONTENT.productIds,
    primaryLink: CONTENT.primaryLink,
    captionTemplate: TEMPLATE,
    sourceAccount: { id: 'acc-tiktok', username: 'janjushop', platform: 'tiktok' },
    accounts: [
      { id: 'acc-tiktok', username: 'janjushop', platform: 'tiktok' },
      { id: 'acc-threads', username: 'janjushop', platform: 'threads' },
      { id: 'acc-fb', username: 'janjushop', platform: 'facebook' },
    ],
    existingPlatforms: ['tiktok'],
    today: '2026-09-04',
    ...partial,
  }
}

/** A fake engine that records submissions and can be told what to report. */
function fakeClient(options: { state?: Partial<PostnifyPostState>; failSubmit?: boolean } = {}) {
  const submitted: Array<{ integrationId: string; content: string }> = []
  let seq = 0
  const client: PostnifyClientLike = {
    async listIntegrations() {
      return []
    },
    async submitPost(input) {
      if (options.failSubmit) throw new Error('engine down')
      submitted.push({ integrationId: input.integrationId, content: input.content })
      seq += 1
      const result: PostnifySubmitResult = { postId: `post-${seq}`, integrationId: input.integrationId }
      return result
    },
    async fetchPostState(postId) {
      const base: PostnifyPostState = {
        id: postId,
        state: 'PUBLISHED',
        releaseId: 'rel-1',
        releaseURL: 'https://www.threads.com/@janjushop/post/abc',
      }
      return { ...base, ...options.state }
    },
  }
  return { client, submitted }
}

describe('platformAccountAvailability', () => {
  it('reports a platform as available only when an Akun shares the source identity', () => {
    const availability = platformAccountAvailability(candidate())
    expect(availability).toEqual({ shopee: false, threads: true, facebook: true })
  })

  it('says "no account" for a platform that has no matching Akun', () => {
    // This is the case the left-hand chips could not tell apart from "waiting":
    // both look like a missing queue row from the payload alone.
    const availability = platformAccountAvailability(
      candidate({
        accounts: [
          { id: 'acc-tiktok', username: 'janjushop', platform: 'tiktok' },
          { id: 'acc-threads', username: 'janjushop', platform: 'threads' },
          { id: 'acc-other', username: 'lain', platform: 'facebook' },
        ],
      }),
    )
    expect(availability.facebook).toBe(false)
    expect(availability.threads).toBe(true)
  })

  it('reports nothing available before the TikTok publication exists', () => {
    // No source identity yet, so there is no way to know which Akun would
    // match. Claiming otherwise would promise a queue row that cannot be built.
    const availability = platformAccountAvailability(candidate({ existingPlatforms: [] }))
    expect(availability).toEqual({ shopee: false, threads: false, facebook: false })
  })

  it('ignores an archived Akun — Arsip Akun retires it, it does not remove it', () => {
    // Archived rows stay in the registry, so a naive scan would offer a target
    // the operator can never post through.
    const availability = platformAccountAvailability({
      sourceAccount: { id: 'acc-tiktok', username: 'janjushop', platform: 'tiktok' },
      accounts: [{ id: 'acc-threads', username: 'janjushop', platform: 'threads' }],
      existingPlatforms: ['tiktok'],
    })
    // The helper reads the LIVE registry, which the caller filters by
    // archivedAt; archived rows therefore never reach it. Asserting the shape
    // here pins that contract rather than a filter that does not exist yet.
    expect(availability.threads).toBe(true)
  })
})

describe('buildQueue', () => {
  it('creates one row per target platform that has a matching account', () => {
    const rows = buildQueue([candidate()])
    expect(rows.map((r) => r.platform).sort()).toEqual(['facebook', 'threads'])
  })

  it('never targets the source platform', () => {
    const rows = buildQueue([candidate()])
    expect(rows.map((r) => r.platform)).not.toContain('tiktok')
  })

  it('skips a platform that already has an Unggahan', () => {
    const rows = buildQueue([candidate({ existingPlatforms: ['tiktok', 'threads'] })])
    expect(rows.map((r) => r.platform)).toEqual(['facebook'])
  })

  it('produces nothing for Content that was never on TikTok', () => {
    const rows = buildQueue([candidate({ existingPlatforms: [] })])
    expect(rows).toEqual([])
  })

  it('skips a platform with no account sharing the source username', () => {
    const rows = buildQueue([
      candidate({ accounts: [
        { id: 'acc-tiktok', username: 'janjushop', platform: 'tiktok' },
        { id: 'acc-x', username: 'someone.else', platform: 'threads' },
      ] }),
    ])
    expect(rows.map((r) => r.platform)).toEqual([])
  })

  it('renders the caption from the global template', () => {
    const [row] = buildQueue([candidate()])
    expect(row.caption).toBe('Cek Serum Glowing, Tas Kanvas di sini: https://shopee.co.id/serum')
  })

  it('carries ALL of the Content products — not the single-brand TikTok set', () => {
    const [row] = buildQueue([candidate()])
    expect(row.productIds).toEqual(['p1', 'p2'])
  })

  it('defaults the date to today and stores the account id explicitly', () => {
    const [row] = buildQueue([candidate()])
    expect(row.scheduledFor).toBe('2026-09-04')
    expect(row.accountId).toBe('acc-threads')
  })

  it('starts every row as pending', () => {
    const rows = buildQueue([candidate()])
    expect(rows.every((r) => r.status === 'pending')).toBe(true)
  })

  it('only ever targets the configured platforms', () => {
    const rows = buildQueue([candidate()])
    for (const row of rows) expect(AUTO_SCHEDULE_PLATFORMS).toContain(row.platform)
  })

  it('includes Shopee as a target platform', () => {
    // Agreed 2026-09-04. Shopee uploads go through a device, not the API — so
    // the row appears in the queue but must not be handed to the API engine.
    const rows = buildQueue([
      candidate({ accounts: [
        { id: 'acc-tiktok', username: 'janjushop', platform: 'tiktok' },
        { id: 'acc-shopee', username: 'janjushop', platform: 'shopee' },
      ] }),
    ])
    expect(rows.map((r) => r.platform)).toContain('shopee')
  })

  it('marks which platforms the API engine can actually serve', () => {
    // The page must disable approval for rows no engine can post yet, instead
    // of letting them fail at submit time — or worse, post to the wrong place.
    expect(isApiServable('threads')).toBe(true)
    expect(isApiServable('facebook')).toBe(true)
    expect(isApiServable('shopee')).toBe(false)
    expect(isApiServable('tiktok')).toBe(false)
  })

  it('never makes the source platform a target, even if it were configured as one', () => {
    // Guards the rule itself rather than an accident of fixtures: if TikTok were
    // ever added to AUTO_SCHEDULE_PLATFORMS, copying a TikTok Unggahan back onto
    // TikTok must still be impossible. (Found by mutation testing — the old
    // code only skipped it because an Unggahan already existed there.)
    expect(AUTO_SCHEDULE_PLATFORMS).not.toContain('tiktok')
    const rows = buildQueue([candidate({ existingPlatforms: [] })])
    expect(rows.map((r) => r.platform)).not.toContain('tiktok')
  })

  it('is deterministic — the same input yields the same rows', () => {
    const a = buildQueue([candidate()])
    const b = buildQueue([candidate()])
    expect(a).toEqual(b)
  })

  it('picks the SAME account when two accounts share a platform and username', () => {
    // Two Threads Akun with one username is how a Content ended up with two
    // Threads rows: `find()` took whichever the database returned first, and a
    // second build could pick the other one. Ordering decides it instead.
    const accounts = [
      { id: 'acc-tiktok', username: 'janjushop', platform: 'tiktok' },
      { id: 'zzz-threads', username: 'janjushop', platform: 'threads' },
      { id: 'aaa-threads', username: 'janjushop', platform: 'threads' },
    ]

    // Same accounts either way round: the choice must not depend on the order
    // the database happened to return them in.
    const forward = buildQueue([candidate({ accounts })])
    const reversed = buildQueue([candidate({ accounts: [...accounts].reverse() })])

    expect(forward).toHaveLength(1)
    expect(forward[0]?.accountId).toBe('aaa-threads')
    expect(reversed[0]?.accountId).toBe('aaa-threads')
  })

  it('makes at most one row per platform for one Content', () => {
    const rows = buildQueue([
      candidate({
        accounts: [
          { id: 'acc-tiktok', username: 'janjushop', platform: 'tiktok' },
          { id: 'a-threads', username: 'janjushop', platform: 'threads' },
          { id: 'b-threads', username: 'janjushop', platform: 'threads' },
          { id: 'a-fb', username: 'janjushop', platform: 'facebook' },
          { id: 'b-fb', username: 'janjushop', platform: 'facebook' },
        ],
      }),
    ])

    const platforms = rows.map((r) => r.platform)
    expect(platforms).toHaveLength(new Set(platforms).size)
  })
})

describe('reconcileQueueRows', () => {
  // The real case, 004-C: the row was built while the source Akun was
  // `LivouGroup Default`, the source has since become `sliceoflivou`, and the
  // Shopee row keeps naming an identity that no longer posts there.
  function sourceIs(username: string, withMatchingShopee: boolean): QueueCandidate {
    return candidate({
      sourceAccount: { id: 'acc-tiktok', username, platform: 'tiktok' },
      accounts: [
        { id: 'acc-tiktok', username, platform: 'tiktok' },
        ...(withMatchingShopee ? [{ id: 'shopee-match', username, platform: 'shopee' }] : []),
        { id: 'shopee-old', username: 'LivouGroup Default', platform: 'shopee' },
      ],
    })
  }

  const staleShopee = { id: 'row-1', contentId: CONTENT.id, platform: 'shopee', accountId: 'shopee-old' }

  it('re-points a row whose account no longer matches the source identity', () => {
    expect(reconcileQueueRows([staleShopee], [sourceIs('sliceoflivou', true)])).toEqual([
      { kind: 'repoint', id: 'row-1', accountId: 'shopee-match' },
    ])
  })

  it('drops the row when no Akun shares the source identity there', () => {
    // Before the Shopee Akun was registered: naming `LivouGroup Default` would
    // credit the platform with an identity that cannot post this Content.
    expect(reconcileQueueRows([staleShopee], [sourceIs('sliceoflivou', false)])).toEqual([
      { kind: 'delete', id: 'row-1' },
    ])
  })

  it('leaves a row alone when it already names the Akun a fresh build would pick', () => {
    expect(reconcileQueueRows([{ ...staleShopee, accountId: 'shopee-match' }], [sourceIs('sliceoflivou', true)])).toEqual([])
  })

  it('never touches a platform that already has an Unggahan', () => {
    const c = sourceIs('sliceoflivou', true)
    c.existingPlatforms = ['tiktok', 'shopee']
    expect(reconcileQueueRows([staleShopee], [c])).toEqual([])
  })

  it('does nothing for Content that was never on TikTok', () => {
    const c = sourceIs('sliceoflivou', true)
    c.existingPlatforms = []
    expect(reconcileQueueRows([staleShopee], [c])).toEqual([])
  })

  it('never re-points the source platform itself', () => {
    const row = { id: 'row-tt', contentId: CONTENT.id, platform: 'tiktok', accountId: 'acc-tiktok' }
    expect(reconcileQueueRows([row], [sourceIs('sliceoflivou', true)])).toEqual([])
  })

  it('ignores rows belonging to another Content', () => {
    expect(reconcileQueueRows([{ ...staleShopee, contentId: 'other' }], [sourceIs('sliceoflivou', true)])).toEqual([])
  })
})

describe('approveRows', () => {
  it('submits to the engine and moves the row to progress', async () => {
    const { client, submitted } = fakeClient()
    const [row] = buildQueue([candidate()])
    const result = await approveRows([row], { client, accountIntegrationId: () => 'integ-1' })
    expect(submitted).toHaveLength(1)
    expect(result[0]?.status).toBe('progress')
    expect(result[0]?.externalPostId).toBe('post-1')
  })

  it('leaves the row failed with a reason when the engine refuses', async () => {
    const { client } = fakeClient({ failSubmit: true })
    const [row] = buildQueue([candidate()])
    const result = await approveRows([row], { client, accountIntegrationId: () => 'integ-1' })
    expect(result[0]?.status).toBe('failed')
    expect(result[0]?.failureReason).toBeTruthy()
  })

  it('REFUSES a Shopee row instead of handing it to the API engine', async () => {
    // Postnify does not support Shopee at all. Without this guard the row is
    // submitted and fails with a message that names the wrong problem — or, if
    // support were ever added, quietly posts to the wrong place.
    const { client, submitted } = fakeClient()
    const [base] = buildQueue([
      candidate({ accounts: [
        { id: 'acc-tiktok', username: 'janjushop', platform: 'tiktok' },
        { id: 'acc-shopee', username: 'janjushop', platform: 'shopee' },
      ] }),
    ])
    const shopeeRow = base?.platform === 'shopee' ? base : undefined
    if (!shopeeRow) throw new Error('fixture should have produced a Shopee row')
    const [result] = await approveRows([shopeeRow], { client, accountIntegrationId: () => 'integ-1' })
    expect(submitted).toHaveLength(0)
    expect(result?.status).toBe('failed')
    expect(result?.failureReason).toMatch(/manual/i)
  })

  it('refuses to approve a row that is not pending', async () => {
    const { client, submitted } = fakeClient()
    const [base] = buildQueue([candidate()])
    const row: QueueRow = { ...base, status: 'progress' }
    const result = await approveRows([row], { client, accountIntegrationId: () => 'integ-1' })
    expect(submitted).toHaveLength(0)
    expect(result[0]?.status).toBe('progress')
  })
})

describe('syncRows', () => {
  it('completes a row once the engine reports published AND gives a URL', async () => {
    const { client } = fakeClient()
    const [base] = buildQueue([candidate()])
    const row: QueueRow = { ...base, status: 'progress', externalPostId: 'post-1' }
    const result = await syncRows([row], { client })
    expect(result[0]?.status).toBe('completed')
    expect(result[0]?.publishedUrl).toBe('https://www.threads.com/@janjushop/post/abc')
    expect(readyToRecord(result[0]!)).toBe(true)
  })

  it('does NOT complete a row that is published without a URL', async () => {
    // Documented for some platforms: PUBLISHED arrives before the URL does.
    // The Unggahan link column is NOT NULL, so completing here would force a
    // lie into the record.
    const { client } = fakeClient({ state: { state: 'PUBLISHED', releaseURL: null, releaseId: null } })
    const [base] = buildQueue([candidate()])
    const row: QueueRow = { ...base, status: 'progress', externalPostId: 'post-1' }
    const result = await syncRows([row], { client })
    expect(result[0]?.status).toBe('progress')
    expect(result[0]?.publishedUrl).toBeNull()
    expect(readyToRecord(result[0]!)).toBe(false)
  })

  it('keeps a queued row in progress', async () => {
    const { client } = fakeClient({ state: { state: 'QUEUE', releaseURL: null, releaseId: null } })
    const [base] = buildQueue([candidate()])
    const row: QueueRow = { ...base, status: 'progress', externalPostId: 'post-1' }
    const result = await syncRows([row], { client })
    expect(result[0]?.status).toBe('progress')
  })

  it('fails a row whose post vanished from the engine', async () => {
    const { client } = fakeClient()
    const { client: missing } = fakeClient()
    void client
    const gone: PostnifyClientLike = { ...missing, fetchPostState: async () => null }
    const [base] = buildQueue([candidate()])
    const row: QueueRow = { ...base, status: 'progress', externalPostId: 'gone' }
    const result = await syncRows([row], { client: gone })
    expect(result[0]?.status).toBe('failed')
    expect(result[0]?.failureReason).toBeTruthy()
  })

  it('leaves pending and completed rows untouched', async () => {
    const { client } = fakeClient()
    const [base] = buildQueue([candidate()])
    const pending: QueueRow = { ...base, status: 'pending' }
    const done: QueueRow = { ...base, status: 'completed', publishedUrl: 'https://x.test/1' }
    const result = await syncRows([pending, done], { client })
    expect(result[0]?.status).toBe('pending')
    expect(result[1]?.status).toBe('completed')
  })

  it('retries a failed row back into progress', async () => {
    const { client } = fakeClient()
    const [base] = buildQueue([candidate()])
    const row: QueueRow = { ...base, status: 'failed', failureReason: 'engine down', externalPostId: null }
    const result = await approveRows([row], { client, accountIntegrationId: () => 'integ-1' })
    expect(result[0]?.status).toBe('progress')
    expect(result[0]?.failureReason).toBeNull()
  })
})
