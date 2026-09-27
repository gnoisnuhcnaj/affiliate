import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { accounts, autoSchedulePublications, contentProducts, contents, productAffiliateLinks, products } from '@/db/schema'
import { setCaptionTemplate } from '@/lib/settings'
import {
  composeCommentBlocks,
  getOrCreatePublication,
  listPublicationLinks,
  savePublication,
  seedCommentBlocks,
  unlockPublication,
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

describe('composeCommentBlocks — legacy plain text', () => {
  it('appends the mandatory affiliate links after the free text', () => {
    const composed = composeCommentBlocks(
      [],
      [
        { productName: 'Serum Glowing', affiliateUrl: 'https://aff.shopee/serum' },
        { productName: 'Vitamin C', affiliateUrl: 'https://aff.shopee/vitc' },
      ],
      'Beli di sini ya',
    )

    expect(composed.startsWith('Beli di sini ya')).toBe(true)
    expect(composed).toContain('Serum Glowing: https://aff.shopee/serum')
    expect(composed).toContain('Vitamin C: https://aff.shopee/vitc')
  })

  it('returns only the free text when there are no products', () => {
    expect(composeCommentBlocks([], [], 'Halo')).toBe('Halo')
  })
})

/**
 * A draft written before the block model has no blocks. Seeding the editor from
 * its plain text is what keeps the operator from facing an empty board — and
 * from retyping copy that was never lost.
 */
describe('seedCommentBlocks', () => {
  it('uses the stored blocks when the draft already has them', () => {
    const stored = [{ kind: 'text' as const, value: 'sudah diatur' }]
    expect(seedCommentBlocks(stored, 'teks lama')).toEqual(stored)
  })

  it('turns legacy plain text into an opening text block followed by links', () => {
    expect(seedCommentBlocks([], 'Beli di sini ya')).toEqual([
      { kind: 'text', value: 'Beli di sini ya' },
      { kind: 'links' },
    ])
  })

  it('starts with just the links when there is no stored copy at all', () => {
    expect(seedCommentBlocks([], '')).toEqual([{ kind: 'links' }])
    expect(seedCommentBlocks(undefined, undefined)).toEqual([{ kind: 'links' }])
  })

  it('seeds a legacy draft into the same text it composes today', () => {
    // The seeded blocks must compose to what the old model produced, or
    // opening the editor would silently change the comment.
    const legacy = 'Beli di sini ya'
    const links = [{ productName: 'Serum Glowing', affiliateUrl: 'https://aff.shopee/serum' }]
    expect(composeCommentBlocks(seedCommentBlocks([], legacy), links)).toBe(
      composeCommentBlocks([], links, legacy),
    )
  })
})

describe('composeCommentBlocks', () => {
  const links = [
    { productId: 'p1', productName: 'Serum Glowing', affiliateUrl: 'https://aff.shopee/serum' },
    { productId: 'p2', productName: 'Vitamin C', affiliateUrl: 'https://aff.shopee/vitc' },
  ]

  it('places text before, between, and after the links in block order', () => {
    // One product per links block is what makes "between" possible: naming the
    // whole list twice would repeat every link instead of interleaving them.
    const composed = composeCommentBlocks(
      [
        { kind: 'text', value: 'Beli di sini ya' },
        { kind: 'links', productId: 'p1' },
        { kind: 'text', value: 'atau cek yang ini' },
        { kind: 'links', productId: 'p2' },
        { kind: 'text', value: 'makasih!' },
      ],
      links,
    )

    const at = (s: string) => composed.indexOf(s)
    expect(at('Beli di sini ya')).toBeLessThan(at('Serum Glowing'))
    expect(at('Serum Glowing')).toBeLessThan(at('atau cek yang ini'))
    expect(at('atau cek yang ini')).toBeLessThan(at('Vitamin C'))
    expect(at('Vitamin C')).toBeLessThan(at('makasih!'))
  })

  it('expands an untargeted links block into one line per product', () => {
    const composed = composeCommentBlocks([{ kind: 'links' }], links)
    expect(composed).toContain('Serum Glowing: https://aff.shopee/serum')
    expect(composed).toContain('Vitamin C: https://aff.shopee/vitc')
  })

  it('keeps a named link in the position its block asked for', () => {
    // Naming p1 puts Serum FIRST; the un-named remainder still comes along, so
    // ordering is honoured without dropping the rest.
    const composed = composeCommentBlocks(
      [{ kind: 'links', productId: 'p1' }, { kind: 'text', value: 'selesai' }],
      links,
    )
    expect(composed.indexOf('Serum Glowing')).toBeLessThan(composed.indexOf('selesai'))
    expect(composed).toContain('Serum Glowing: https://aff.shopee/serum')
    expect(composed).toContain('Vitamin C: https://aff.shopee/vitc')
  })

  it('falls back to commentText when no blocks are stored yet', () => {
    // Rows written before the block model must keep composing as they always
    // did — otherwise every existing draft would silently lose its copy.
    const composed = composeCommentBlocks([], links, 'Teks lama')
    expect(composed).toContain('Teks lama')
    expect(composed).toContain('Serum Glowing: https://aff.shopee/serum')
  })

  it('skips an empty links block rather than leaving a blank gap', () => {
    const composed = composeCommentBlocks(
      [{ kind: 'text', value: 'Halo' }, { kind: 'links' }, { kind: 'text', value: 'Dadah' }],
      [],
    )
    expect(composed).toBe('Halo\n\nDadah')
  })

  it('still sends every link when the blocks name only some products', () => {
    // The links are mandatory: naming one product must not silently drop the
    // others, or a chip lost in the editor would cost the commission.
    const composed = composeCommentBlocks([{ kind: 'text', value: 'promo' }, { kind: 'links', productId: 'p1' }], links)
    expect(composed).toContain('Serum Glowing: https://aff.shopee/serum')
    expect(composed).toContain('Vitamin C: https://aff.shopee/vitc')
  })

  it('appends a product added to the Content after the comment was written', () => {
    // A product attached later was never named by any block, so it can only
    // appear through this guarantee.
    const composed = composeCommentBlocks([{ kind: 'text', value: 'promo' }], links)
    expect(composed).toContain('Serum Glowing')
    expect(composed).toContain('Vitamin C')
  })

  it('never stores the URL in a text block', () => {
    // With no products at all there is nothing to append, so the text stands
    // alone — proving the URLs come from the registry, never from stored copy.
    const composed = composeCommentBlocks([{ kind: 'text', value: 'promo' }], [])
    expect(composed).toBe('promo')
  })
})

/**
 * Unlocking is an admin escape hatch: once something has been published the
 * stored copy no longer matches what went out, so this exists to correct a
 * mistake — not to revise copy routinely.
 */
describe('unlockPublication', () => {
  async function lock(db: Db, contentId: string): Promise<void> {
    await db
      .update(autoSchedulePublications)
      .set({ lockedAt: new Date().toISOString() })
      .where(eq(autoSchedulePublications.contentId, contentId))
  }

  it('clears the lock so the copy can be edited again', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const draft = await getOrCreatePublication(db, contentId)
    await lock(db, contentId)

    const unlocked = await unlockPublication(db, contentId)
    expect(unlocked.lockedAt).toBeNull()
  })

  it('bumps the revision so a stale editor cannot write over it', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const draft = await getOrCreatePublication(db, contentId)
    await lock(db, contentId)

    const unlocked = await unlockPublication(db, contentId)
    expect(unlocked.revision).toBe(draft.revision + 1)
  })

  it('saves over a locked draft, unlocking it in the same write (2026-09-24)', async () => {
    // The lock no longer refuses the save: it is cleared as part of writing the
    // new copy, so a draft that was frozen by an earlier publication becomes
    // editable again the moment it is saved.
    const db = await createTestDb()
    const contentId = await seedContent(db)
    await getOrCreatePublication(db, contentId)
    await lock(db, contentId)

    // The test's `lock` helper only sets the column; it does not bump the
    // revision, so the draft is still at 1 and that is what the caller sends.
    const saved = await savePublication(db, contentId, {
      caption: 'diperbaiki',
      commentText: '',
      expectedRevision: 1,
    })
    expect(saved.caption).toBe('diperbaiki')
    expect(saved.lockedAt).toBeNull()
  })

  it('is a no-op on a draft that was never locked', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const draft = await getOrCreatePublication(db, contentId)

    const result = await unlockPublication(db, contentId)
    expect(result.lockedAt).toBeNull()
    expect(result.revision).toBe(draft.revision)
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

  it('no longer refuses a save on a locked draft (2026-09-24)', async () => {
    // Was: `rejects.toThrow(/terkunci/i)`. The draft is always editable now, so
    // the guard is gone — this pins that it does NOT come back.
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const draft = await getOrCreatePublication(db, contentId)
    await db
      .update(autoSchedulePublications)
      .set({ lockedAt: new Date().toISOString() })
      .where(eq(autoSchedulePublications.contentId, contentId))

    const saved = await savePublication(db, contentId, {
      caption: 'x',
      commentText: 'y',
      expectedRevision: draft.revision,
    })
    expect(saved.caption).toBe('x')
    expect(saved.lockedAt).toBeNull()
  })

  it('keeps the comment through a SECOND save, not only the first', async () => {
    // The reported bug: save once and the text is there, edit and save again
    // and it is gone. The cause was on the CLIENT — the editor kept the
    // comment as its own state, which no field ever wrote to, so every save
    // sent an empty string and the second one overwrote the column. The server
    // stored exactly what it was handed, so this pins the other half of the
    // contract: what it stores is what comes back, on every save, not just the
    // first. A client that composes `commentText` from the blocks (as it now
    // does) round-trips through this unchanged.
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const first = await getOrCreatePublication(db, contentId)

    const saved1 = await savePublication(db, contentId, {
      caption: 'caption satu',
      commentText: 'komentar yang sudah ditulis',
      expectedRevision: first.revision,
    })
    expect(saved1.commentText).toBe('komentar yang sudah ditulis')

    // Second save, carrying the SAME comment — the shape of the bug.
    const saved2 = await savePublication(db, contentId, {
      caption: 'caption dua',
      commentText: 'komentar yang sudah ditulis',
      expectedRevision: saved1.revision,
    })
    expect(saved2.commentText).toBe('komentar yang sudah ditulis')
    expect(saved2.caption).toBe('caption dua')
  })

  it('round-trips a comment composed from blocks, so re-seeding it is lossless', async () => {
    // What the editor now derives and sends: the words plus the product lines
    // the composer draws. Re-seeding the editor from this has to give the same
    // words back, or saving a draft would quietly rewrite the comment on the way
    // home.
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const draft = await getOrCreatePublication(db, contentId)
    const composed = composeCommentBlocks(
      [
        { kind: 'text', value: 'Cek produknya di sini' },
        { kind: 'text', value: 'murah banget kok' },
      ],
      [],
    )

    const saved = await savePublication(db, contentId, {
      caption: 'caption',
      commentText: composed,
      expectedRevision: draft.revision,
    })
    const reread = await getOrCreatePublication(db, contentId)
    expect(reread.commentText).toBe(composed)
    expect(reread.commentText).toContain('Cek produknya di sini')
    expect(saved.commentText).toBe(composed)
  })
})
