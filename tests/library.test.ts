import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, photoProducts, photoSlides, photos, products, unggahans } from '@/db/schema'
import {
  deleteLibraryItem,
  listLibraryItems,
  nextContentCodeNumber,
  replacePhotoSlides,
  updateLibraryItem,
  validateLibraryMedia,
} from '@/lib/api-library'

type Db = Awaited<ReturnType<typeof createTestDb>>

/** Insert one photos row with the NOT NULL baseline filled in. */
async function seedItem(
  db: Db,
  over: Partial<typeof photos.$inferInsert> & { filename?: string },
): Promise<string> {
  const id = nanoid()
  await db.insert(photos).values({
    id,
    filename: `pic-${id}.jpg`,
    ...over,
  })
  return id
}

describe('validateLibraryMedia', () => {
  it('requires a known jenis', () => {
    expect(validateLibraryMedia({ jenis: 'story' })).toBe('Jenis harus single_photo, carousel, atau reel')
  })

  it('single_photo requires exactly its cover', () => {
    expect(validateLibraryMedia({ jenis: 'single_photo', hasCover: false })).toBe('Single photo wajib punya 1 foto')
    expect(validateLibraryMedia({ jenis: 'single_photo', hasCover: true })).toBeNull()
  })

  it('carousel requires at least one slide — ID Content replaced judul as identity', () => {
    expect(validateLibraryMedia({ jenis: 'carousel', slideTotal: 0 })).toBe(
      'Carousel wajib punya minimal 1 slide',
    )
    expect(validateLibraryMedia({ jenis: 'carousel', slideTotal: 2 })).toBeNull()
  })

  it('reel requires a video', () => {
    expect(validateLibraryMedia({ jenis: 'reel' })).toBe('Reel wajib punya file video')
    expect(validateLibraryMedia({ jenis: 'reel', videoFilename: 'v.mp4' })).toBeNull()
  })
})

describe('listLibraryItems', () => {
  it('lists newest first and aggregates slides in playback order (cover excluded)', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'lama', uploadedAt: '2026-01-01T00:00:00.000Z' })
    await seedItem(db, { id: 'baru', uploadedAt: '2026-02-01T00:00:00.000Z' })
    for (const [i, filename] of ['slide-b.jpg', 'slide-a.jpg'].entries()) {
      await db.insert(photoSlides).values({
        id: nanoid(),
        photoId: 'baru',
        filename,
        position: i + 2,
      })
    }

    const items = await listLibraryItems(db)
    expect(items.map((i) => i.id)).toEqual(['baru', 'lama'])
    expect(items[0].slideFilenames).toEqual(['slide-b.jpg', 'slide-a.jpg']) // position order
    expect(items[1].slideFilenames).toEqual([])
  })

  it('aggregates featured products ordered by position (ADR-0008, primary first)', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'multi' })
    await db.insert(products).values({
      id: 'p1',
      brand: 'A',
      name: 'Primary',
      photoFilename: 'p.jpg',
      shopeeLink: 'https://s1',
      picName: 'x',
    })
    await db.insert(photoProducts).values([
      { id: nanoid(), photoId: 'multi', productId: null, position: 2, productName: 'Second', brand: 'B', shopeeLink: 'https://s2', affiliateLink: 'https://s2' },
      { id: nanoid(), photoId: 'multi', productId: 'p1', productName: 'Primary', brand: 'A', shopeeLink: 'https://s1', affiliateLink: 'https://s1' },
    ])

    const view = (await listLibraryItems(db)).find((i) => i.id === 'multi')
    // Insert order is scrambled on purpose — position must win.
    expect(view?.products.map((p) => p.productName)).toEqual(['Primary', 'Second'])
    expect(view?.products[0]).toMatchObject({ productId: 'p1', brand: 'A', affiliateLink: 'https://s1' })
  })

  it('exposes the server-assigned ID Content; legacy rows stay nullable', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'coded', contentCode: '001-S' })
    await seedItem(db, { id: 'legacy', contentCode: null })

    const items = await listLibraryItems(db)
    expect(items.find((i) => i.id === 'coded')?.contentCode).toBe('001-S')
    expect(items.find((i) => i.id === 'legacy')?.contentCode).toBeNull()
  })
})

describe('nextContentCodeNumber', () => {
  it('returns max numeric prefix + 1 globally across jenis; legacy NULLs are ignored', async () => {
    const db = await createTestDb()
    expect(await nextContentCodeNumber(db)).toBe(1) // empty table starts at 001
    await seedItem(db, { id: 'a', contentCode: '003-C' })
    await seedItem(db, { id: 'b', contentCode: '012-R' })
    await seedItem(db, { id: 'c', contentCode: null })
    expect(await nextContentCodeNumber(db)).toBe(13)
  })
})

describe('replacePhotoSlides', () => {
  it('writes slides at positions 2..N and reports dropped keys', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'c1' })
    await db.insert(photoSlides).values([
      { id: nanoid(), photoId: 'c1', filename: 'old-2.jpg', position: 2 },
      { id: nanoid(), photoId: 'c1', filename: 'old-3.jpg', position: 3 },
    ])

    const dropped = await replacePhotoSlides(db, 'c1', ['new-2.jpg'])
    expect(dropped.sort()).toEqual(['old-2.jpg', 'old-3.jpg'])

    const slides = await db.select().from(photoSlides)
    expect(slides).toHaveLength(1)
    expect(slides[0]).toMatchObject({ photoId: 'c1', filename: 'new-2.jpg', position: 2 })

    // clearing everything is legal for a cover-only carousel
    const cleared = await replacePhotoSlides(db, 'c1', [])
    expect(cleared).toEqual(['new-2.jpg'])
    expect(await db.select().from(photoSlides)).toHaveLength(0)
  })
})

describe('updateLibraryItem', () => {
  it('updates editable fields and keeps media untouched', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'p1', judul: 'Draft', picName: '' })

    const removed = await updateLibraryItem(db, 'p1', {
      judul: 'Final',
      picName: 'Rina',
      comment: 'approved',
    })
    expect(removed).toEqual([])

    const view = (await listLibraryItems(db)).find((i) => i.id === 'p1')
    expect(view?.judul).toBe('Final')
    expect(view?.picName).toBe('Rina')
    expect(view?.comment).toBe('approved')
  })

  it('diffs the joint cover+slides set so reorders never drop referenced keys', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'c1', filename: 'cover.jpg', jenis: 'carousel', judul: 'Katalog' })
    await db.insert(photoSlides).values({ id: nanoid(), photoId: 'c1', filename: 's2.jpg', position: 2 })

    // Promote the old slide to cover, demote the old cover to slide 2 —
    // both keys stay referenced, so nothing may be reported removed.
    const reordered = await updateLibraryItem(db, 'c1', { coverFilename: 's2.jpg', slideFilenames: ['cover.jpg'] })
    expect(reordered).toEqual([])
    let view = (await listLibraryItems(db)).find((i) => i.id === 'c1')
    expect(view?.filename).toBe('s2.jpg')
    expect(view?.slideFilenames).toEqual(['cover.jpg'])

    // Now genuinely shrink the set → the removed key surfaces.
    const shrunk = await updateLibraryItem(db, 'c1', { slideFilenames: [] })
    expect(shrunk).toEqual(['cover.jpg'])
    view = (await listLibraryItems(db)).find((i) => i.id === 'c1')
    expect(view?.slideFilenames).toEqual([])
  })

  it('reports the previous key when a reel video is swapped', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'r1', filename: '', jenis: 'reel', judul: 'Promo', videoFilename: 'old.mp4' })

    const removed = await updateLibraryItem(db, 'r1', { videoFilename: 'new.mp4' })
    expect(removed).toEqual(['old.mp4'])

    // same key again → nothing removed
    expect(await updateLibraryItem(db, 'r1', { videoFilename: 'new.mp4' })).toEqual([])
  })
})

describe('deleteLibraryItem', () => {
  it('refuses while an Unggahan references the item', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'used' })
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: '@livou', platform: 'threads', handledBy: 'human' })
    await db.insert(unggahans).values({
      id: nanoid(),
      photoId: 'used',
      platform: 'threads',
      socialAccountId: accountId,
      linkUpload: 'https://threads.net/@x/post/1',
      uploadedAt: '2026-08-25',
      createdAt: '2026-08-25T00:00:00.000Z',
    })

    const refused = await deleteLibraryItem(db, 'used')
    expect(refused.ok).toBe(false)
    expect(refused.usedBy).toBe(1)
    expect((await listLibraryItems(db))).toHaveLength(1)
  })

  it('deletes item + slides and returns every owned storage key', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'gone', filename: 'cover.jpg', jenis: 'carousel', judul: 'K', videoFilename: 'clip.mp4' })
    await db.insert(photoSlides).values([
      { id: nanoid(), photoId: 'gone', filename: 's2.jpg', position: 2 },
      { id: nanoid(), photoId: 'gone', filename: 's3.jpg', position: 3 },
    ])

    const result = await deleteLibraryItem(db, 'gone')
    expect(result.ok).toBe(true)
    expect(result.storageKeys.sort()).toEqual(['clip.mp4', 'cover.jpg', 's2.jpg', 's3.jpg'])
    expect(await listLibraryItems(db)).toHaveLength(0)
    expect(await db.select().from(photoSlides)).toHaveLength(0) // cascade

    // deleting an unknown id is a no-op success
    const missing = await deleteLibraryItem(db, 'nope')
    expect(missing).toMatchObject({ ok: true, usedBy: 0, storageKeys: [] })
  })
})
