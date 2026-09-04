import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import {
  accounts,
  contents,
  contentProducts,
  products,
  unggahans,
  autoScheduleQueue,
} from '@/db/schema'
import { buildCandidatesForContent, findBacklogContents, validateTiktokPublication } from '@/lib/queue-build'

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedContent(db: Db, contentCode: string | null = '012-C'): Promise<string> {
  const id = nanoid()
  await db.insert(contents).values({ id, filename: `pic-${id}.jpg`, contentCode })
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

  it('returns nothing for a Content that never went out on TikTok', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    await seedAccount(db, 'tiktok')
    await seedProduct(db, contentId, 'p1', 'Serum Glowing', 'Livou')

    expect(await buildCandidatesForContent(db, contentId)).toEqual([])
  })

  it('skips a Content whose TikTok Akun is archived', async () => {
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
    expect(await buildCandidatesForContent(db, contentId)).toEqual([])
  })
})

describe('findBacklogContents', () => {
  it('flags Content with no TikTok Unggahan as needing a backfill', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db, '014-C')
    await seedProduct(db, contentId, 'p1', 'Serum Glowing', 'Livou')
    const backlog = await findBacklogContents(db)
    expect(backlog.map((b) => b.contentId)).toEqual([contentId])
  })

  it('does NOT flag Content that already went out on TikTok', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db, '012-C')
    const tiktok = await seedAccount(db, 'tiktok')
    await seedProduct(db, contentId, 'p1', 'Serum Glowing', 'Livou')
    await seedUnggahan(db, contentId, tiktok, 'tiktok')

    expect(await findBacklogContents(db)).toEqual([])
  })

  it('reports the ID Content so the page can show what to fix', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db, '099-S')
    await seedProduct(db, contentId, 'p1', 'Serum Glowing', 'Livou')
    const [entry] = await findBacklogContents(db)
    expect(entry?.contentCode).toBe('099-S')
  })

  it('ignores Content that has no products — it cannot be marketed anyway', async () => {
    const db = await createTestDb()
    await seedContent(db, '015-C')
    expect(await findBacklogContents(db)).toEqual([])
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
})
