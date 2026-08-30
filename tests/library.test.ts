import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, contentProducts, contentSlides, contents, products, unggahans } from '@/db/schema'
import {
  deleteLibraryItem,
  listLibraryItems,
  nextContentCodeNumber,
  readMediaQueue,
  replacePhotoSlides,
  updateLibraryItem,
  validateLibraryMedia,
} from '@/lib/api-library'

type Db = Awaited<ReturnType<typeof createTestDb>>

/** Insert one contents row with the NOT NULL baseline filled in. */
async function seedItem(
  db: Db,
  over: Partial<typeof contents.$inferInsert> & { filename?: string },
): Promise<string> {
  const id = nanoid()
  await db.insert(contents).values({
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

describe('readMediaQueue', () => {
  const file = (name: string) => new File([new Uint8Array([1])], name, { type: 'image/png' })

  it('membangun ulang urutan antrean dari tiga field sejajar', () => {
    const a = file('a.png')
    const b = file('b.png')
    expect(
      readMediaQueue({ kinds: ['photo', 'video', 'photo'], photoFiles: [a, b], videoKeys: ['v1.mp4'] }),
    ).toEqual([
      { kind: 'photo', file: a },
      { kind: 'video', key: 'v1.mp4' },
      { kind: 'photo', file: b },
    ])
  })

  it('menolak daftar yang tidak sepadan', () => {
    // kinds meminta 2 foto tapi hanya 1 dikirim
    expect(readMediaQueue({ kinds: ['photo', 'photo'], photoFiles: [file('a.png')], videoKeys: [] })).toBeNull()
    // kinds meminta video tapi tidak ada key
    expect(readMediaQueue({ kinds: ['video'], photoFiles: [], videoKeys: [] })).toBeNull()
    // foto berlebih yang tidak diminta kinds
    expect(readMediaQueue({ kinds: ['photo'], photoFiles: [file('a.png'), file('b.png')], videoKeys: [] })).toBeNull()
    // key video berlebih
    expect(readMediaQueue({ kinds: ['video'], photoFiles: [], videoKeys: ['v1.mp4', 'v2.mp4'] })).toBeNull()
  })

  it('menolak nilai jenis slot yang tidak dikenal', () => {
    expect(readMediaQueue({ kinds: ['photo', 'gif'], photoFiles: [file('a.png')], videoKeys: [] })).toBeNull()
  })

  it('antrean kosong menghasilkan daftar kosong, bukan null', () => {
    expect(readMediaQueue({ kinds: [], photoFiles: [], videoKeys: [] })).toEqual([])
  })
})

describe('listLibraryItems', () => {
  it('lists newest first and aggregates slides in playback order (cover excluded)', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'lama', uploadedAt: '2026-01-01T00:00:00.000Z' })
    await seedItem(db, { id: 'baru', uploadedAt: '2026-02-01T00:00:00.000Z' })
    for (const [i, filename] of ['slide-b.jpg', 'slide-a.jpg'].entries()) {
      await db.insert(contentSlides).values({
        id: nanoid(),
        contentId: 'baru',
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
    await db.insert(contentProducts).values([
      { id: nanoid(), contentId: 'multi', productId: null, position: 2, productName: 'Second', brand: 'B', shopeeLink: 'https://s2', affiliateLink: 'https://s2' },
      { id: nanoid(), contentId: 'multi', productId: 'p1', productName: 'Primary', brand: 'A', shopeeLink: 'https://s1', affiliateLink: 'https://s1' },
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
    await db.insert(contentSlides).values([
      { id: nanoid(), contentId: 'c1', filename: 'old-2.jpg', position: 2 },
      { id: nanoid(), contentId: 'c1', filename: 'old-3.jpg', position: 3 },
    ])

    const dropped = await replacePhotoSlides(db, 'c1', ['new-2.jpg'])
    expect(dropped.sort()).toEqual(['old-2.jpg', 'old-3.jpg'])

    const slides = await db.select().from(contentSlides)
    expect(slides).toHaveLength(1)
    expect(slides[0]).toMatchObject({ contentId: 'c1', filename: 'new-2.jpg', position: 2 })

    // clearing everything is legal for a cover-only carousel
    const cleared = await replacePhotoSlides(db, 'c1', [])
    expect(cleared).toEqual(['new-2.jpg'])
    expect(await db.select().from(contentSlides)).toHaveLength(0)
  })
})

describe('updateLibraryItem', () => {
  it('updates editable fields and keeps media untouched', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'p1', judul: 'Draft', picName: '' })

    const removed = await updateLibraryItem(db, 'p1', {
      judul: 'Final',
      picName: 'Rina',
    })
    expect(removed).toEqual([])

    const view = (await listLibraryItems(db)).find((i) => i.id === 'p1')
    expect(view?.judul).toBe('Final')
    expect(view?.picName).toBe('Rina')
  })

  it('diffs the joint cover+slides set so reorders never drop referenced keys', async () => {
    const db = await createTestDb()
    await seedItem(db, { id: 'c1', filename: 'cover.jpg', jenis: 'carousel', judul: 'Katalog' })
    await db.insert(contentSlides).values({ id: nanoid(), contentId: 'c1', filename: 's2.jpg', position: 2 })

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
      contentId: 'used',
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
    await db.insert(contentSlides).values([
      { id: nanoid(), contentId: 'gone', filename: 's2.jpg', position: 2 },
      { id: nanoid(), contentId: 'gone', filename: 's3.jpg', position: 3 },
    ])

    const result = await deleteLibraryItem(db, 'gone')
    expect(result.ok).toBe(true)
    expect(result.storageKeys.sort()).toEqual(['clip.mp4', 'cover.jpg', 's2.jpg', 's3.jpg'])
    expect(await listLibraryItems(db)).toHaveLength(0)
    expect(await db.select().from(contentSlides)).toHaveLength(0) // cascade

    // deleting an unknown id is a no-op success
    const missing = await deleteLibraryItem(db, 'nope')
    expect(missing).toMatchObject({ ok: true, usedBy: 0, storageKeys: [] })
  })
})
