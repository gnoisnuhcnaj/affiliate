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
  type EngineClientLike,
  type QueueCandidate,
  type QueueRow,
} from '@/lib/auto-schedule'
import type { AutomateToolPostState, AutomateToolSubmitResult } from '@/lib/automate-tools/types'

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
    // The Content's chosen handle — what targets are matched against.
    identityUsername: 'janjushop',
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
function fakeClient(options: { state?: Partial<AutomateToolPostState>; failSubmit?: boolean } = {}) {
  const submitted: Array<{ accountId: string; content: string }> = []
  let seq = 0
  const client: EngineClientLike = {
    async submitPost(input) {
      if (options.failSubmit) throw new Error('engine down')
      submitted.push({ accountId: input.accountId, content: input.content })
      seq += 1
      const result: AutomateToolSubmitResult = { postId: `post-${seq}`, accountId: input.accountId }
      return result
    },
    async fetchPostState(postId) {
      const base: AutomateToolPostState = {
        id: postId,
        status: 'published',
        releaseId: 'rel-1',
        releaseUrl: 'https://www.threads.com/@janjushop/post/abc',
        publishedAt: null,
      }
      return { ...base, ...options.state }
    },
  }
  return { client, submitted }
}

describe('platformAccountAvailability', () => {
  const REGISTRY = [
    { id: 'acc-tiktok', username: 'janjushop', platform: 'tiktok' },
    { id: 'acc-threads', username: 'janjushop', platform: 'threads' },
    { id: 'acc-shopee', username: 'janjushop', platform: 'shopee' },
  ]

  it('asks every platform the same question: do you have this username?', () => {
    // The registry is keyed (platform, username), so one name is legitimately
    // four rows on four platforms. A Content picks the NAME once and this is
    // what each platform answers for it — no TikTok gate in the way.
    expect(platformAccountAvailability(REGISTRY, { username: 'janjushop' })).toEqual({
      tiktok: true,
      shopee: true,
      instagram: false,
      threads: true,
      facebook: false,
    })
  })

  it('matches the username regardless of case or a leading @', () => {
    expect(platformAccountAvailability(REGISTRY, { username: '@JanJuShop' }).threads).toBe(true)
  })

  it('reports "no account" for a platform with no row for that name', () => {
    const availability = platformAccountAvailability(REGISTRY, { username: 'lain' })
    expect(availability).toEqual({ tiktok: false, shopee: false, instagram: false, threads: false, facebook: false })
  })

  it('reports nothing available before a name is chosen', () => {
    // There is no identity to look for yet. Claiming otherwise would promise a
    // queue row that cannot be built.
    expect(platformAccountAvailability(REGISTRY, null)).toEqual({
      tiktok: false,
      shopee: false,
      instagram: false,
      threads: false,
      facebook: false,
    })
    expect(platformAccountAvailability(REGISTRY, { username: '   ' })).toEqual({
      tiktok: false,
      shopee: false,
      instagram: false,
      threads: false,
      facebook: false,
    })
  })

  it('does not promise TikTok availability for a handle registered only on Threads', () => {
    const result = platformAccountAvailability([{ id: 'threads-only', username: '@janxcxs', platform: 'threads' }], { username: 'JANXCXS' })
    expect(result).toEqual({ tiktok: false, shopee: false, instagram: false, threads: true, facebook: false })
  })

  it('reports instagram availability when an Instagram account carries the chosen handle', () => {
    const result = platformAccountAvailability([{ id: 'ig-1', username: '@janjushop', platform: 'instagram' }], { username: 'janjushop' })
    expect(result).toEqual({ tiktok: false, shopee: false, instagram: true, threads: false, facebook: false })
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

  it('produces rows without a TikTok Unggahan, since TikTok stopped being the gate', () => {
    // TikTok is a peer platform now (2026-09-26): a Content with a chosen
    // handle owes work on every target whether or not it was posted there.
    const rows = buildQueue([candidate({ existingPlatforms: [] })])
    expect(rows.map((r) => r.platform).sort()).toEqual(['facebook', 'threads'])
  })

  it('produces nothing when no handle has been chosen', () => {
    // With no identity there is no name to match a target against, so a row
    // would name an account nobody chose.
    const rows = buildQueue([candidate({ identityUsername: null })])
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

  it('includes Instagram as a target platform when a matching Instagram account exists', () => {
    const rows = buildQueue([
      candidate({ accounts: [
        { id: 'acc-tiktok', username: 'janjushop', platform: 'tiktok' },
        { id: 'acc-ig', username: 'janjushop', platform: 'instagram' },
      ] }),
    ])
    expect(rows.map((r) => r.platform)).toEqual(['instagram'])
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
      identityUsername: username,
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

  it('deletes a row once no handle is chosen, rather than re-pointing it', () => {
    // With no identity the row cannot name an account anybody chose, so it is
    // removed — the same fate as a row whose Akun no longer exists, and the
    // reason it must not be left behind pointing at a guess (2026-09-26).
    const c = sourceIs('sliceoflivou', true)
    c.existingPlatforms = []
    c.identityUsername = null
    expect(reconcileQueueRows([staleShopee], [c])).toEqual([{ kind: 'delete', id: 'row-1' }])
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
    const { client } = fakeClient({ state: { status: 'published', releaseUrl: null, releaseId: null } })
    const [base] = buildQueue([candidate()])
    const row: QueueRow = { ...base, status: 'progress', externalPostId: 'post-1' }
    const result = await syncRows([row], { client })
    expect(result[0]?.status).toBe('progress')
    expect(result[0]?.publishedUrl).toBeNull()
    expect(readyToRecord(result[0]!)).toBe(false)
  })

  it('keeps a queued row in progress', async () => {
    const { client } = fakeClient({ state: { status: 'queued', releaseUrl: null, releaseId: null } })
    const [base] = buildQueue([candidate()])
    const row: QueueRow = { ...base, status: 'progress', externalPostId: 'post-1' }
    const result = await syncRows([row], { client })
    expect(result[0]?.status).toBe('progress')
  })

  it('leaves a row in progress when the engine reports a state we cannot read', async () => {
    // The highest-value assertion in this change. An unrecognised state is not
    // evidence of anything, and this is the working Threads path: if the
    // normalisation ever maps it to 'published' the queue mints an Unggahan
    // with a URL nobody received, and if it maps to 'failed' it offers a retry
    // for a post that may already be live. Stranding the row is the only answer
    // that invents nothing — and the cost, a row waiting longer than it should,
    // is one a person can see and fix.
    const { client } = fakeClient({ state: { status: 'unknown', releaseUrl: null, releaseId: null } })
    const [base] = buildQueue([candidate()])
    const row: QueueRow = { ...base, status: 'progress', externalPostId: 'post-1' }
    const result = await syncRows([row], { client })
    expect(result[0]?.status).toBe('progress')
    expect(result[0]?.publishedUrl).toBeNull()
    expect(readyToRecord(result[0]!)).toBe(false)
  })

  it('does not fail a row whose engine state is unreadable', async () => {
    // The companion to the assertion above: 'unknown' must not fall through to
    // the failure branch either. A post we cannot read about is not a failed
    // post.
    const { client } = fakeClient({ state: { status: 'unknown', releaseUrl: null, releaseId: null } })
    const [base] = buildQueue([candidate()])
    const row: QueueRow = { ...base, status: 'progress', externalPostId: 'post-1' }
    const result = await syncRows([row], { client })
    expect(result[0]?.status).not.toBe('failed')
    expect(result[0]?.failureReason).toBeNull()
  })

  it('fails a row whose post vanished from the engine', async () => {
    const { client } = fakeClient()
    const { client: missing } = fakeClient()
    void client
    const gone: EngineClientLike = { ...missing, fetchPostState: async () => null }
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
