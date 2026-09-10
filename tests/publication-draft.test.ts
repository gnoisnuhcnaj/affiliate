import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { accounts, autoSchedulePublications, contentProducts, contents, productAffiliateLinks, products } from '@/db/schema'
import { setCaptionTemplate } from '@/lib/settings'
import {
  composeCommentText,
  getOrCreatePublication,
  listPublicationLinks,
  savePublication,
} from '@/lib/publication-draft'

/**
 * The shared draft is the thing every platform publishes from, so these tests
 * pin the two promises that make it safe: the copy is shared (never per
 * platform) and the affiliate links are resolved from the registry (never
 * silently downgraded to a direct catalog link).
 */

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedContent(db: Db): Promise<string> {
  const id = nanoid()
  await db.insert(contents).values({ id, filename: `pic-${id}.jpg` })
  return id
}

async function seedProduct(db: Db, name: string): Promise<string> {
  const id = nanoid()
  await db.insert(products).values({
    id,
    name,
    brand: 'Livou',
    picName: 'PIC',
    photoFilename: `product-${id}.jpg`,
    shopeeLink: `https://shopee.co.id/${encodeURIComponent(name)}`,
    tiktokLink: null,
  })
  return id
}

async function linkProduct(
  db: Db,
  contentId: string,
  productId: string,
  position: number,
): Promise<void> {
  await db.insert(contentProducts).values({
    id: nanoid(),
    contentId,
    productId,
    position,
    productName: 'snapshot name',
    brand: 'Livou',
    shopeeLink: 'https://shopee.co.id/direct',
    affiliateLink: 'https://shopee.co.id/direct',
  })
}

async function seedAffiliate(db: Db, productId: string, link: string): Promise<string> {
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, platform: 'shopee', username: `aff-${accountId}` })
  await db.insert(productAffiliateLinks).values({
    id: nanoid(),
    productId,
    affiliateAccountId: accountId,
    platform: 'shopee',
    link,
  })
  return accountId
}

describe('getOrCreatePublication', () => {
  it('renders a caption with no injected affiliate link', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const productId = await seedProduct(db, 'Serum Glowing')
    await linkProduct(db, contentId, productId, 1)
    await setCaptionTemplate(db, 'Cek {produk} di sini: {link}')

    const draft = await getOrCreatePublication(db, contentId)

    // The link placeholder resolves to EMPTY, not to the direct Shopee link:
    // affiliate links belong in the comment, not baked into shared copy. The
    // orphaned colon from the template is trimmed too.
    expect(draft.caption).toBe('Cek Serum Glowing di sini')
    expect(draft.caption).not.toContain('shopee')
  })

  it('creates exactly one draft per Content and returns it on later calls', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)

    const first = await getOrCreatePublication(db, contentId)
    await savePublication(db, contentId, { caption: 'satu', commentText: 'dua', expectedRevision: first.revision })
    const second = await getOrCreatePublication(db, contentId)

    expect(second.id).toBe(first.id)
    expect(second.caption).toBe('satu')
    expect(second.commentText).toBe('dua')
  })

  it('keeps an edited caption instead of re-rendering the template', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const productId = await seedProduct(db, 'Serum Glowing')
    await linkProduct(db, contentId, productId, 1)
    await setCaptionTemplate(db, 'Cek {produk} di sini: {link}')

    const draft = await getOrCreatePublication(db, contentId)
    await savePublication(db, contentId, {
      caption: 'Caption tulisan sendiri',
      commentText: '',
      expectedRevision: draft.revision,
    })
    // Re-rendering here would silently undo a human edit on every refetch.
    const after = await getOrCreatePublication(db, contentId)

    expect(after.caption).toBe('Caption tulisan sendiri')
  })
})

describe('listPublicationLinks', () => {
  it('lists every featured product in feature order with its affiliate link', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const first = await seedProduct(db, 'Serum Glowing')
    const second = await seedProduct(db, 'Vitamin C')
    await linkProduct(db, contentId, second, 2)
    await linkProduct(db, contentId, first, 1)
    await seedAffiliate(db, first, 'https://aff.shopee/serum')
    await seedAffiliate(db, second, 'https://aff.shopee/vitc')

    const links = await listPublicationLinks(db, contentId)

    expect(links.map((l) => l.productName)).toEqual(['Serum Glowing', 'Vitamin C'])
    expect(links.map((l) => l.affiliateUrl)).toEqual([
      'https://aff.shopee/serum',
      'https://aff.shopee/vitc',
    ])
  })

  it('reports a product with no affiliate link instead of falling back to the direct link', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const productId = await seedProduct(db, 'Tanpa Affiliate')
    await linkProduct(db, contentId, productId, 1)

    const links = await listPublicationLinks(db, contentId)

    expect(links).toHaveLength(1)
    expect(links[0]?.affiliateUrl).toBe('')
    expect(links[0]?.missing).toBe(true)
    // A silent fallback here would ship a link nobody earns commission from.
    expect(links[0]?.affiliateUrl).not.toContain('shopee.co.id/direct')
  })
})

describe('composeCommentText', () => {
  it('appends the mandatory affiliate links after the free text', () => {
    const composed = composeCommentText('Beli di sini ya', [
      { productName: 'Serum Glowing', affiliateUrl: 'https://aff.shopee/serum' },
      { productName: 'Vitamin C', affiliateUrl: 'https://aff.shopee/vitc' },
    ])

    expect(composed.startsWith('Beli di sini ya')).toBe(true)
    expect(composed).toContain('Serum Glowing: https://aff.shopee/serum')
    expect(composed).toContain('Vitamin C: https://aff.shopee/vitc')
  })

  it('returns only the free text when there are no products', () => {
    expect(composeCommentText('Halo', [])).toBe('Halo')
  })
})

describe('savePublication', () => {
  it('bumps the revision so a stale client cannot overwrite a newer draft', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const draft = await getOrCreatePublication(db, contentId)
    const saved = await savePublication(db, contentId, {
      caption: 'a',
      commentText: 'b',
      expectedRevision: draft.revision,
    })

    expect(saved.revision).toBe(draft.revision + 1)

    // The same stale revision must now be refused rather than applied.
    await expect(
      savePublication(db, contentId, { caption: 'c', commentText: 'd', expectedRevision: draft.revision }),
    ).rejects.toThrow(/sudah berubah/i)
  })

  it('refuses to save a locked draft', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const draft = await getOrCreatePublication(db, contentId)
    await db
      .update(autoSchedulePublications)
      .set({ lockedAt: new Date().toISOString() })
      .where(eq(autoSchedulePublications.contentId, contentId))

    await expect(
      savePublication(db, contentId, { caption: 'x', commentText: 'y', expectedRevision: draft.revision }),
    ).rejects.toThrow(/terkunci/i)
  })
})
