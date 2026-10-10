import { describe, expect, it, vi } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import {
  accounts,
  contents,
  contentProducts,
  products,
  unggahans,
} from '@/db/schema'
import { buildAllCandidates, buildCandidatesForContent, needsTiktokBackfill, parsePublicationDate, validateTiktokPublication } from '@/lib/queue-build'

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedContent(db: Db, contentCode: string | null = '012-C'): Promise<string> {
  const id = nanoid()
  await db.insert(contents).values({ id, filename: `pic-${id}.jpg`, contentCode, accountUsername: 'janjushop' })
  return id
}

async function seedProduct(db: Db, contentId: string, productId: string, name: string, brand: string): Promise<void> {
  await db.insert(products).values({
    id: productId,
    brand,
    name,
    photoFilename: 'p.jpg',
    shopeeLink: `https://shopee.ee/${productId}`,
    tiktokLink: null,
    picName: 'Jan',
  })
  await db.insert(contentProducts).values({
    id: nanoid(),
    contentId,
    productId,
    productName: name,
    brand,
    shopeeLink: `https://shopee.ee/${productId}`,
    tiktokLink: null,
    affiliateLink: `https://shopee.ee/${productId}`,
    position: 1,
  })
}

async function seedAccount(db: Db, platform: string, username = 'janjushop'): Promise<string> {
  const id = nanoid()
  await db.insert(accounts).values({ id, platform, username })
  return id
}

async function seedUnggahan(db: Db, contentId: string, accountId: string, platform: string): Promise<void> {
  await db.insert(unggahans).values({
    id: nanoid(),
    contentId,
    platform,
    socialAccountId: accountId,
    linkUpload: `https://example.com/${platform}/1`,
    uploadedAt: '2026-09-01',
  })
}

describe('batch candidate reads', () => {
  it('uses a bounded number of SELECTs as the library grows', async () => {
    const db = await createTestDb()
    await seedAccount(db, 'threads')
    const first = await seedContent(db)
    await seedProduct(db, first, 'p1', 'Serum', 'Livou')
    const selects = vi.spyOn(db, 'select')
    const initial = await buildAllCandidates(db)
    const count = selects.mock.calls.length
    selects.mockClear()
    for (let i = 0; i < 5; i++) {
      const id = await seedContent(db, `${i + 20}-C`)
      await seedProduct(db, id, `p${i + 2}`, `Produk ${i}`, 'Livou')
    }
    const expanded = await buildAllCandidates(db)
    expect(initial).toHaveLength(1)
    expect(expanded).toHaveLength(6)
    expect(selects.mock.calls.length).toBe(count)
    expect(count).toBeLessThanOrEqual(7)
    selects.mockRestore()
  })
})

describe('buildCandidatesForContent', () => {
  it('builds a candidate from a Content that already went out on TikTok', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const tiktok = await seedAccount(db, 'tiktok')
    await seedAccount(db, 'threads')
    await seedProduct(db, contentId, 'p1', 'Serum Glowing', 'Livou')
    await seedUnggahan(db, contentId, tiktok, 'tiktok')

    const candidates = await buildCandidatesForContent(db, contentId)
    expect(candidates).toHaveLength(1)
    expect(candidates[0]?.existingPlatforms).toContain('tiktok')
    expect(candidates[0]?.sourceAccount?.id).toBe(tiktok)
  })

  it('carries ALL featured products, not the single-brand set', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const tiktok = await seedAccount(db, 'tiktok')
    await seedAccount(db, 'threads')
    await seedProduct(db, contentId, 'p1', 'Serum Glowing', 'Livou')
    await seedUnggahan(db, contentId, tiktok, 'tiktok')

    const [candidate] = await buildCandidatesForContent(db, contentId)
    expect(candidate?.productIds).toEqual(['p1'])
    expect(candidate?.productNames).toEqual(['Serum Glowing'])
  })

  it('resolves the primary product link from the LIVE registry, not the snapshot', async () => {
    // ADR-0003 / ADR-0008: the link is resolved live, so renaming the product
    // propagates to everything that markets it.
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const tiktok = await seedAccount(db, 'tiktok')
    await seedAccount(db, 'threads')
    await seedProduct(db, contentId, 'p1', 'Serum Glowing', 'Livou')
    // The snapshot row still holds the old link; the registry has the new one.
    await db
      .update(contentProducts)
      .set({ shopeeLink: 'https://shopee.ee/LAMA' })
      .where(eq(contentProducts.contentId, contentId))
    await seedUnggahan(db, contentId, tiktok, 'tiktok')

    const [candidate] = await buildCandidatesForContent(db, contentId)
    expect(candidate?.primaryLink).toBe('https://shopee.ee/p1')
  })

  it('builds a candidate from the chosen handle without any TikTok publication', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    await seedAccount(db, 'threads')
    await seedProduct(db, contentId, 'p1', 'Serum Glowing', 'Livou')

    const [candidate] = await buildCandidatesForContent(db, contentId)
    expect(candidate?.identityUsername).toBe('janjushop')
    expect(candidate?.sourceAccount).toBeNull()
    expect(candidate?.existingPlatforms).toEqual([])
  })

  it('keeps other platforms eligible when the optional TikTok account is archived', async () => {
    // An Akun is archived, never hard-deleted (CONTEXT.md, Arsip Akun) — and
    // the FK would refuse a delete anyway. The builder must not resurrect an
    // archived identity as a source to copy from.
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const tiktok = await seedAccount(db, 'tiktok')
    await seedAccount(db, 'threads')
    await seedProduct(db, contentId, 'p1', 'Serum Glowing', 'Livou')
    await seedUnggahan(db, contentId, tiktok, 'tiktok')

    await db.update(accounts).set({ archivedAt: '2026-09-02T00:00:00.000Z' }).where(eq(accounts.id, tiktok))
    const [candidate] = await buildCandidatesForContent(db, contentId)
    expect(candidate?.sourceAccount).toBeNull()
    expect(candidate?.accounts.some((account) => account.id === tiktok)).toBe(false)
    expect(candidate?.accounts.some((account) => account.platform === 'threads')).toBe(true)
  })

  it('does not infer an identity from a TikTok account when no handle was chosen', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    await db.update(contents).set({ accountUsername: null }).where(eq(contents.id, contentId))
    const tiktok = await seedAccount(db, 'tiktok')
    await seedProduct(db, contentId, 'p1', 'Serum Glowing', 'Livou')
    await seedUnggahan(db, contentId, tiktok, 'tiktok')
    expect(await buildCandidatesForContent(db, contentId)).toEqual([])
  })
})

/**
 * The rule behind the Workspace's backlog mark. Pure, so it is tested without a
 * database — it used to be reachable only through the `findBacklogContents`
 * query that listed the backlog on the old /auto-schedule page.
 */
describe('needsTiktokBackfill', () => {
  it('flags a Content with a product and no TikTok Unggahan', () => {
    expect(needsTiktokBackfill({ platforms: [], hasProduct: true })).toBe(true)
    // Another platform does not stand in for TikTok — the copy starts FROM
    // TikTok, so only a TikTok Unggahan clears the backlog.
    expect(needsTiktokBackfill({ platforms: ['shopee', 'threads'], hasProduct: true })).toBe(true)
  })

  it('does not flag a Content that already went out on TikTok', () => {
    expect(needsTiktokBackfill({ platforms: ['tiktok'], hasProduct: true })).toBe(false)
    expect(needsTiktokBackfill({ platforms: ['shopee', 'tiktok'], hasProduct: true })).toBe(false)
  })

  it('never flags a Content with no product — it cannot be marketed anyway', () => {
    expect(needsTiktokBackfill({ platforms: [], hasProduct: false })).toBe(false)
    expect(needsTiktokBackfill({ platforms: ['tiktok'], hasProduct: false })).toBe(false)
  })
})

describe('validateTiktokPublication', () => {
  it('accepts a normal TikTok post URL', () => {
    const result = validateTiktokPublication({ accountId: 'acc-1', link: 'https://www.tiktok.com/@u/video/1' })
    expect(result).toBeNull()
  })

  it('accepts the short links staff copy from the app', () => {
    // vt.tiktok.com / vm.tiktok.com resolve via subdomain matching — verified
    // against detectPlatform, not assumed.
    expect(validateTiktokPublication({ accountId: 'a', link: 'https://vt.tiktok.com/ZSj1/' })).toBeNull()
    expect(validateTiktokPublication({ accountId: 'a', link: 'https://vm.tiktok.com/abc/' })).toBeNull()
  })

  it('rejects a link from another platform', () => {
    const result = validateTiktokPublication({ accountId: 'a', link: 'https://shopee.co.id/product/1' })
    expect(result).toMatch(/TikTok/)
  })

  it('rejects a missing account', () => {
    expect(validateTiktokPublication({ accountId: '', link: 'https://www.tiktok.com/@u/video/1' })).toMatch(/Akun/)
  })

  it('rejects a missing link', () => {
    expect(validateTiktokPublication({ accountId: 'a', link: '   ' })).toMatch(/Link/)
  })

  it('rejects something that is not a URL at all', () => {
    expect(validateTiktokPublication({ accountId: 'a', link: 'bukan-url' })).toMatch(/TikTok/)
  })

  /**
   * The bug this pins (2026-09-30): a link pasted WITHOUT `https://` was
   * accepted by the form and then refused by this rule with "Link harus
   * berasal dari TikTok" — a message the form never shows, so the operator
   * saw a rejection for a link they had watched pass.
   *
   * It failed because this rule used `detectPlatform` (host only; a
   * scheme-less host throws inside `new URL` and is caught to null) while the
   * form used `detectPlatformByMarker` (retries with a scheme). Both ends now
   * read the same function, so a link the form calls TikTok is TikTok here.
   */
  it('accepts a scheme-less TikTok link, exactly as the form accepts it', () => {
    expect(validateTiktokPublication({ accountId: 'a', link: 'tiktok.com/@sliceoflivou/asdfa' })).toBeNull()
    expect(validateTiktokPublication({ accountId: 'a', link: 'www.tiktok.com/@u/video/1' })).toBeNull()
    expect(validateTiktokPublication({ accountId: 'a', link: 'vm.tiktok.com/abc/' })).toBeNull()
  })

  it('agrees with the form on a scheme-less link from ANOTHER platform', () => {
    // The other half of the same fix: reading the whole string must not turn
    // a bare host into a false accept either.
    expect(validateTiktokPublication({ accountId: 'a', link: 'shopee.co.id/product/1' })).toMatch(/TikTok/)
    expect(validateTiktokPublication({ accountId: 'a', link: 'facebook.com/livou' })).toMatch(/TikTok/)
  })
})

describe('parsePublicationDate', () => {
  // The fallback is a bare day, matching `businessDateToday()`.
  const TODAY = '2026-09-25'
  const TODAY_ISO = '2026-09-24T17:00:00.000Z' // midnight WIB

  it('stores the operator clock as a UTC instant, so it reads back in WIB', () => {
    // The regression: storing '2026-09-05T14:30' verbatim makes `new Date`
    // read it as UTC, and `formatWib` then renders 21.30 — seven hours late.
    // Measured under TZ=UTC, which is what the Dockerfile runs.
    expect(parsePublicationDate('2026-09-05T14:30', TODAY)).toBe('2026-09-05T07:30:00.000Z')
  })

  it('keeps a bare day at WIB midnight rather than UTC midnight', () => {
    // UTC midnight would be 07:00 WIB — a publication that went out on the 5th
    // would be filed under the 5th only by luck, and sorted against its
    // clocked siblings inconsistently.
    expect(parsePublicationDate('2026-09-05', TODAY)).toBe('2026-09-04T17:00:00.000Z')
  })

  it('accepts an instant that already carries a zone, unchanged', () => {
    expect(parsePublicationDate('2026-09-05T07:30:00.000Z', TODAY)).toBe('2026-09-05T07:30:00.000Z')
  })

  it('falls back to today, also as a WIB instant', () => {
    expect(parsePublicationDate('', TODAY)).toBe(TODAY_ISO)
    expect(parsePublicationDate(null, TODAY)).toBe(TODAY_ISO)
    expect(parsePublicationDate(undefined, TODAY)).toBe(TODAY_ISO)
    expect(parsePublicationDate('nonsense', TODAY)).toBe(TODAY_ISO)
    expect(parsePublicationDate('05/09/2026', TODAY)).toBe(TODAY_ISO)
  })

  it('falls back on a well-shaped but impossible date', () => {
    // `2026-13-45` matches the pattern but is not a date; parseManualTime
    // returns null for it, and the fallback takes over.
    expect(parsePublicationDate('2026-13-45', TODAY)).toBe(TODAY_ISO)
  })
})
