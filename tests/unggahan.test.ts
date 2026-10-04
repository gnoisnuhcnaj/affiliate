import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, contentProducts, contents, products, publicationAttempts } from '@/db/schema'
import { deleteLibraryItem } from '@/lib/api-library'
import {
  createUnggahan,
  deleteUnggahan,
  detectPlatform,
  listUnggahans,
  normalizePostUrl,
  suggestSocialAccountHandle,
  UnggahanDuplicateError,
  updateUnggahan,
  validateUnggahan,
} from '@/lib/api-unggahan'

type Db = Awaited<ReturnType<typeof createTestDb>>

/**
 * Insert one library item (contents row) to attach Unggahan records to. A
 * detached PRIMARY product snapshot rides along so judul-less items still
 * resolve their "brand · product" label like in production (ADR-0008).
 */
async function seedItem(
  db: Db,
  over: Partial<typeof contents.$inferInsert> = {},
): Promise<string> {
  const id = nanoid()
  await db.insert(contents).values({
    id,
    filename: `pic-${id}.jpg`,
    ...over,
  })
  await db.insert(contentProducts).values({
    id: nanoid(),
    contentId: id,
    productId: null,
    productName: 'Poster Gajian',
    brand: 'Livou',
    shopeeLink: 'https://shopee.ee/poster',
    tiktokLink: null,
    affiliateLink: 'https://shopee.ee/poster',
  })
  return id
}

async function seedAccount(
  db: Awaited<ReturnType<typeof createTestDb>>,
  username = '@livougroup',
  platform = 'tiktok',
) {
  const id = nanoid()
  await db.insert(accounts).values({ id, username, platform })
  return id
}

/** Every Unggahan needs at least one registered product (see CONTEXT.md). */
async function seedProduct(db: Db): Promise<string> {
  const id = nanoid()
  await db.insert(products).values({
    id,
    brand: 'Livou',
    name: 'Produk Uji',
    photoFilename: `prod-${id}.jpg`,
    shopeeLink: 'https://shopee.co.id/x',
    picName: 'Sinta',
  })
  return id
}

describe('normalizePostUrl', () => {
  it('keeps an already-absolute link as-is', () => {
    expect(normalizePostUrl('https://www.threads.net/@livou/post/123')).toBe('https://www.threads.net/@livou/post/123')
    expect(normalizePostUrl('http://tiktok.com/@a/video/1')).toBe('http://tiktok.com/@a/video/1')
  })

  it('adds the missing scheme so a pasted bare link just works', () => {
    expect(normalizePostUrl('threads.net/@livou/post/123')).toBe('https://threads.net/@livou/post/123')
    expect(normalizePostUrl('www.threads.net/@livou/post/123')).toBe('https://www.threads.net/@livou/post/123')
  })

  it('lets shorteners through — detection is a UX assist, not a gate', () => {
    expect(normalizePostUrl('bit.ly/xyz')).toBe('https://bit.ly/xyz')
    expect(normalizePostUrl('shp.ee/abc')).toBe('https://shp.ee/abc')
  })

  it('rejects input that is not a post link at all', () => {
    expect(normalizePostUrl('')).toBeNull()
    expect(normalizePostUrl('https://')).toBeNull()
    // A bare path or a post ID must not pass as a host.
    expect(normalizePostUrl('/p/CODE')).toBeNull()
    expect(normalizePostUrl('CdgDummySeed01')).toBeNull()
  })

  it('rejects non-http schemes instead of rewriting them', () => {
    expect(normalizePostUrl('javascript:alert(1)')).toBeNull()
    expect(normalizePostUrl('ftp://threads.net/a')).toBeNull()
  })
})

describe('detectPlatform', () => {
  it('maps hosts to the five platforms', () => {
    expect(detectPlatform('https://www.threads.net/@livou/post/123')).toBe('threads')
    expect(detectPlatform('https://www.threads.com/@livou/post/123')).toBe('threads')
    expect(detectPlatform('https://www.facebook.com/watch/?v=9')).toBe('facebook')
    expect(detectPlatform('https://fb.watch/abc/')).toBe('facebook')
    expect(detectPlatform('https://www.instagram.com/p/Cxyz/')).toBe('instagram')
    expect(detectPlatform('https://vt.tiktok.com/ZSabc/')).toBe('tiktok')
    expect(detectPlatform('https://www.tiktok.com/@livou/video/7123')).toBe('tiktok')
    expect(detectPlatform('https://vt.tiktokv.com/share/abc')).toBe('tiktok')
    expect(detectPlatform('https://s.shopee.co.id/abc')).toBe('shopee')
    expect(detectPlatform('https://live.shopee.co.id/pc/video?itemId=1')).toBe('shopee')
    expect(detectPlatform('https://shopee.id/video/xyz')).toBe('shopee')
  })

  it('returns null for unknown hosts and garbage', () => {
    expect(detectPlatform('https://x.com/status/1')).toBeNull()
    expect(detectPlatform('bukan-url')).toBeNull()
    expect(detectPlatform('')).toBeNull()
  })
})

describe('suggestSocialAccountHandle', () => {
  it('extracts @handle when the URL path carries one', () => {
    expect(suggestSocialAccountHandle('https://www.tiktok.com/@livougroup/video/7123')).toBe('@livougroup')
    expect(suggestSocialAccountHandle('https://www.threads.net/@promo.livou/post/9')).toBe('@promo.livou')
  })

  it('suggests bare profile segments on Facebook/Instagram, skipping reserved paths', () => {
    expect(suggestSocialAccountHandle('https://www.instagram.com/livou.group/')).toBe('@livou.group')
    expect(suggestSocialAccountHandle('https://www.facebook.com/livougroup/reel/123')).toBe('@livougroup')
    expect(suggestSocialAccountHandle('https://www.instagram.com/p/Cxyz/')).toBeNull() // post path
    expect(suggestSocialAccountHandle('https://www.facebook.com/people/Nama/12345')).toBeNull()
  })

  it('returns null when the path has no handle segment', () => {
    expect(suggestSocialAccountHandle('https://fb.watch/abc/')).toBeNull() // share host, opaque ID
    expect(suggestSocialAccountHandle('https://www.tiktok.com/live/encodes/1')).toBeNull()
    expect(suggestSocialAccountHandle('bukan-url')).toBeNull()
  })
})

describe('validateUnggahan', () => {
  it('requires products first, then library item, account, and platform — link stays optional', () => {
    expect(validateUnggahan({})).toBe('Pilih minimal satu produk')
    expect(
      validateUnggahan({ productIds: ['p1'], contentId: '', socialAccountId: 'a', linkUpload: 'https://x', platform: 'tiktok' }),
    ).toBe('Content wajib dipilih')
    expect(
      validateUnggahan({ productIds: ['p1'], contentId: 'c', socialAccountId: '', linkUpload: 'https://x', platform: 'tiktok' }),
    ).toBe('Akun sosmed wajib dipilih')
    // Link diisi belakangan lewat edit — creation tanpa link tetap valid.
    expect(validateUnggahan({ productIds: ['p1'], contentId: 'c', socialAccountId: 'a', platform: 'tiktok' })).toBeNull()
    expect(
      validateUnggahan({ productIds: ['p1'], contentId: 'c', socialAccountId: 'a', linkUpload: 'https://x', platform: 'myspace' }),
    ).toBe('Platform harus threads, facebook, instagram, tiktok, atau shopee')
  })

  it('rejects links that are not URLs or clearly from another platform', () => {
    expect(
      validateUnggahan({ productIds: ['p1'], contentId: 'c', socialAccountId: 'a', linkUpload: 'bukan url', platform: 'tiktok' }),
    ).toBe('Link upload harus URL postingan yang valid')
    expect(
      validateUnggahan({
        productIds: ['p1'],
        contentId: 'c',
        socialAccountId: 'a',
        linkUpload: 'https://www.tiktok.com/@a/video/1',
        platform: 'threads',
      }),
    ).toBe('Link bukan berasal dari platform yang dipilih')
    // Detection is a UX assist, never a gate — unrecognized hosts (shorteners)
    // pass so the staff's manual platform choice stands.
    expect(
      validateUnggahan({ productIds: ['p1'], contentId: 'c', socialAccountId: 'a', linkUpload: 'https://shp.ee/abc123', platform: 'shopee' }),
    ).toBeNull()
    expect(
      validateUnggahan({ productIds: ['p1'], contentId: 'c', socialAccountId: 'a', linkUpload: 'https://bit.ly/xyz', platform: 'facebook' }),
    ).toBeNull()
  })

  it('accepts a valid unggahan with or without explicit date', () => {
    expect(
      validateUnggahan({
        productIds: ['p1'],
        contentId: 'c',
        socialAccountId: 'a',
        linkUpload: 'https://www.tiktok.com/@livou/video/1',
        platform: 'tiktok',
      }),
    ).toBeNull()
    expect(
      validateUnggahan({
        productIds: ['p1'],
        contentId: 'c',
        socialAccountId: 'a',
        linkUpload: 'https://www.instagram.com/reel/abc/',
        platform: 'instagram',
        uploadedAt: '2026-08-25',
      }),
    ).toBeNull()
  })

  it('rejects an invalid uploadedAt date string', () => {
    expect(
      validateUnggahan({
        productIds: ['p1'],
        contentId: 'c',
        socialAccountId: 'a',
        linkUpload: 'https://www.tiktok.com/@a/video/1',
        platform: 'tiktok',
        uploadedAt: 'besok',
      }),
    ).toBe('Tanggal upload tidak valid')
  })
})

describe('createUnggahan + listUnggahans', () => {
  it('records an unggahan and joins library item/account info in the view', async () => {
    const db = await createTestDb()
    const itemId = await seedItem(db, { judul: 'Poster Gajian' })
    const accountId = await seedAccount(db)
    const productId = await seedProduct(db)

    const id = await createUnggahan(db, {
      contentId: itemId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@livougroup/video/7123',
      notes: 'reel perdana',
      productIds: [productId],
    })
    expect(id).toBeTruthy()

    const view = (await listUnggahans(db)).find((u) => u.id === id)
    expect(view?.itemName).toBe('Poster Gajian') // judul wins as label
    expect(view?.itemType).toBe('single_photo')
    expect(view?.accountName).toBe('@livougroup')
    expect(view?.handledBy).toBe('human') // default Team Type
    expect(view?.platform).toBe('tiktok')
    expect(view?.uploadedAt).toBeTruthy() // defaulted to today
  })

  it('reports the Content creation method and the publication method', async () => {
    const db = await createTestDb()
    // A creation method lives on the Content, so it only reaches /uploaded by
    // being read through the library join rather than off the Unggahan.
    const itemId = await seedItem(db, { creationMethod: 'ai_generate' })
    const accountId = await seedAccount(db)
    const productId = await seedProduct(db)

    const manual = await createUnggahan(db, {
      contentId: itemId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@a/video/1',
      productIds: [productId],
    })
    const auto = await createUnggahan(db, {
      contentId: itemId,
      platform: 'threads',
      socialAccountId: accountId,
      linkUpload: 'https://www.threads.com/@a/post/1',
      productIds: [productId],
      method: 'auto',
    })

    const views = await listUnggahans(db)
    const manualView = views.find((u) => u.id === manual)
    const autoView = views.find((u) => u.id === auto)

    expect(manualView?.creationMethod).toBe('ai_generate')
    // Omitting the method is how every manual path spells it — the column's
    // default IS 'manual', so a caller never has to name it.
    expect(manualView?.method).toBe('manual')
    expect(autoView?.method).toBe('auto')
  })

  it('reports no comment and no failed attempts on a plain manual upload', async () => {
    const db = await createTestDb()
    const itemId = await seedItem(db)
    const accountId = await seedAccount(db)
    const productId = await seedProduct(db)

    const id = await createUnggahan(db, {
      contentId: itemId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@a/video/2',
      productIds: [productId],
    })

    const view = (await listUnggahans(db)).find((u) => u.id === id)
    // An empty array, not an absent key: the table renders a count from this,
    // and a missing field would read as "unknown" rather than "none".
    expect(view?.failedAttempts).toEqual([])
    expect(view?.commentText).toBeNull()
  })

  it('stores a bare pasted link as a full https URL', async () => {
    const db = await createTestDb()
    const itemId = await seedItem(db, { judul: 'Poster Gajian' })
    const accountId = await seedAccount(db)
    const productId = await seedProduct(db)

    const id = await createUnggahan(db, {
      contentId: itemId,
      platform: 'threads',
      socialAccountId: accountId,
      // As pasted from the share sheet — no scheme.
      linkUpload: 'threads.net/@livougroup/post/ABC123',
      productIds: [productId],
    })

    const view = (await listUnggahans(db)).find((u) => u.id === id)
    expect(view?.linkUpload).toBe('https://threads.net/@livougroup/post/ABC123')
  })

  it('labels items without judul as "brand · product"', async () => {
    const db = await createTestDb()
    const itemId = await seedItem(db, { judul: null }) // classic single photo
    const accountId = await seedAccount(db)
    const productId = await seedProduct(db)
    await createUnggahan(db, {
      contentId: itemId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@livou/video/1',
      productIds: [productId],
    })
    const view = (await listUnggahans(db))[0]
    expect(view.itemName).toBe('Livou · Poster Gajian')
  })

  /**
   * This USED to read "allows reposting the same item to the same platform
   * (no dedupe)" and to expect two rows. The rule was reversed on 2026-09-30
   * — one Content × one platform = one Unggahan — so the test now pins the
   * refusal instead. A repost is recorded as a NEW Content; correcting a
   * record is `updateUnggahan`.
   */
  it('refuses a second Unggahan for the same content and platform', async () => {
    const db = await createTestDb()
    const itemId = await seedItem(db)
    const accountId = await seedAccount(db)
    const productId = await seedProduct(db)
    const input = {
      contentId: itemId,
      platform: 'tiktok' as const,
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@livou/video/1',
      productIds: [productId],
    }
    const first = await createUnggahan(db, input)
    await expect(
      createUnggahan(db, { ...input, linkUpload: 'https://www.tiktok.com/@livou/video/2' }),
    ).rejects.toThrow(UnggahanDuplicateError)
    expect(first).toBeTruthy()
    expect((await listUnggahans(db)).length).toBe(1)
  })

  it('carries failed attempts through the queue row onto the publication', async () => {
    const db = await createTestDb()
    const itemId = await seedItem(db)
    const accountId = await seedAccount(db, '@a', 'threads')
    const productId = await seedProduct(db)

    const id = await createUnggahan(db, {
      contentId: itemId,
      platform: 'threads',
      socialAccountId: accountId,
      linkUpload: 'https://www.threads.com/@a/post/1',
      productIds: [productId],
      method: 'auto',
    })

    // Attempts hang off the queue row and reach the publication through its
    // back-reference — the two tables never touch each other directly.
    const queueId = nanoid()
    await db.insert(autoScheduleQueue).values({
      id: queueId,
      contentId: itemId,
      platform: 'threads',
      accountId,
      caption: 'caption',
      productIds: JSON.stringify([productId]),
      scheduledFor: '2026-09-10',
      unggahanId: id,
    })
    await db.insert(publicationAttempts).values([
      {
        id: nanoid(),
        queueId,
        kind: 'main',
        attemptNumber: 1,
        failureCode: 'dispatch_failed',
        failureMessage: 'koneksi putus',
        failedAt: '2026-09-10T01:00:00.000Z',
      },
      {
        id: nanoid(),
        queueId,
        kind: 'main',
        attemptNumber: 2,
        failureCode: 'dispatch_failed',
        failureMessage: 'koneksi putus lagi',
        failedAt: '2026-09-10T02:00:00.000Z',
      },
    ])

    const view = (await listUnggahans(db)).find((u) => u.id === id)
    expect(view?.failedAttempts).toHaveLength(2)
    // Newest first, so the table's badge and the dialog's first line agree on
    // which failure was last.
    expect(view?.failedAttempts[0]?.attemptNumber).toBe(2)
    expect(view?.failedAttempts[0]?.failureMessage).toBe('koneksi putus lagi')
  })

})

describe('updateUnggahan', () => {
  it('edits link, date, account, and notes; keeps untouched fields', async () => {
    const db = await createTestDb()
    const itemId = await seedItem(db)
    const accA = await seedAccount(db, '@a', 'instagram')
    const accB = await seedAccount(db, '@b', 'instagram')
    const productId = await seedProduct(db)
    const id = (await createUnggahan(db, {
      contentId: itemId,
      platform: 'instagram',
      socialAccountId: accA,
      linkUpload: 'https://www.instagram.com/p/A1/',
      notes: 'lama',
      productIds: [productId],
    }))!

    await updateUnggahan(db, id, {
      socialAccountId: accB,
      linkUpload: 'https://www.instagram.com/p/B2/',
      uploadedAt: '2026-08-20',
      notes: 'baru',
    })
    const view = (await listUnggahans(db)).find((u) => u.id === id)
    expect(view?.accountName).toBe('@b')
    expect(view?.linkUpload).toContain('/p/B2/')
    expect(view?.uploadedAt).toBe('2026-08-20')
    expect(view?.notes).toBe('baru')
  })
})

describe('deleteUnggahan', () => {
  it('removes one unggahan row only', async () => {
    const db = await createTestDb()
    const itemId = await seedItem(db)
    const accountId = await seedAccount(db)
    const productId = await seedProduct(db)
    const id = (await createUnggahan(db, {
      contentId: itemId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@a/video/1',
      productIds: [productId],
    }))!
    await deleteUnggahan(db, id)
    expect(await listUnggahans(db)).toHaveLength(0)
  })
})

describe('delete guards', () => {
  it('refuses deleting a library item still referenced by unggahan, allows after removal', async () => {
    const db = await createTestDb()
    const itemId = await seedItem(db)
    const accountId = await seedAccount(db)
    const productId = await seedProduct(db)
    const uggId = (await createUnggahan(db, {
      contentId: itemId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@a/video/1',
      productIds: [productId],
    }))!

    const refused = await deleteLibraryItem(db, itemId)
    expect(refused.ok).toBe(false)
    expect(refused.usedBy).toBe(1)

    await deleteUnggahan(db, uggId)
    const allowed = await deleteLibraryItem(db, itemId)
    expect(allowed.ok).toBe(true)
  })
})
