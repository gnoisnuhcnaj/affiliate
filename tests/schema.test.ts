import { describe, expect, it } from 'vitest'
import { asc, eq } from 'drizzle-orm'
import { readFileSync } from 'node:fs'
import { nanoid } from 'nanoid'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { createTestDb } from './helpers/test-db'
import * as schema from '@/db/schema'
import { accountHistory, accounts, collectionContents, collections, contentProducts, contentSlides, contents, productAffiliateLinks, productPhotos, products, unggahans } from '@/db/schema'

describe('database schema', () => {
  it('insert & select collection with contents', async () => {
    const db = await createTestDb()
    const colId = nanoid()
    await db.insert(collections).values({
      id: colId,
      name: 'Yellow Butter Outfit',
      captionTemplate: 'Cute yellow outfit! Get it here: {link}',
    })
    const contentId = nanoid()
    await db.insert(contents).values({ id: contentId, filename: 'a.jpg' })
    await db.insert(collectionContents).values({ collectionId: colId, contentId, position: 0 })

    const rows = await db.select().from(collections)
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe('active') // default applied

    const photoRows = await db.select().from(contents)
    expect(photoRows).toHaveLength(1)
  })

  it('supports the gallery model: uploadedAt auto-fill, multi-album join', async () => {
    const db = await createTestDb()
    const contentId = nanoid()
    await db.insert(contents).values({ id: contentId, filename: 'g.jpg' })
    const colA = nanoid()
    const colB = nanoid()
    await db.insert(collections).values([
      { id: colA, name: 'Album A', captionTemplate: 't' },
      { id: colB, name: 'Album B', captionTemplate: 't' },
    ])
    await db.insert(collectionContents).values([
      { collectionId: colA, contentId, position: 0 },
      { collectionId: colB, contentId, position: 0 },
    ])
    expect(await db.select().from(collectionContents)).toHaveLength(2)
    const photoRows = await db.select().from(contents)
    expect(photoRows[0].uploadedAt).toBeTruthy()
  })

  it('cascades album entries when a collection is deleted, keeping gallery contents', async () => {
    const db = await createTestDb()
    const colId = nanoid()
    const contentId = nanoid()
    await db.insert(collections).values({ id: colId, name: 'Album', captionTemplate: 't' })
    await db.insert(contents).values({ id: contentId, filename: 'g.jpg' })
    await db.insert(collectionContents).values({ collectionId: colId, contentId, position: 0 })

    await db.delete(collections).where(eq(collections.id, colId))

    expect(await db.select().from(collectionContents)).toHaveLength(0)
    expect(await db.select().from(contents)).toHaveLength(1) // gallery photo survives
  })

  it('contents carry picName with its default', async () => {
    const db = await createTestDb()
    const contentId = nanoid()
    await db.insert(contents).values({ id: contentId, filename: 'm.jpg' })
    const row = (await db.select().from(contents).where(eq(contents.id, contentId)))[0]
    expect(row.picName).toBe('')

    await db.update(contents).set({ picName: 'Andi' }).where(eq(contents.id, contentId))
    const updated = (await db.select().from(contents).where(eq(contents.id, contentId)))[0]
    expect(updated.picName).toBe('Andi')
  })
})

describe('products registry', () => {
  it('inserts with required fields; tiktokLink defaults to null, createdAt auto-filled', async () => {
    const db = await createTestDb()
    const id = nanoid()
    await db.insert(products).values({
      id,
      brand: 'Livou',
      name: 'Yellow Dress',
      photoFilename: 'p1.jpg',
      shopeeLink: 'https://shopee.co.id/livou/yellow-dress',
      picName: 'Andi',
    })
    const row = (await db.select().from(products).where(eq(products.id, id)))[0]
    expect(row.tiktokLink).toBeNull()
    expect(row.createdAt).toBeTruthy()
    expect(row.shopeeLink).toBe('https://shopee.co.id/livou/yellow-dress')
  })

  it('round-trips a product with tiktokLink set', async () => {
    const db = await createTestDb()
    const id = nanoid()
    await db.insert(products).values({
      id,
      brand: 'Livou',
      name: 'Canvas Tote',
      photoFilename: 'p2.webp',
      shopeeLink: 'https://shopee.co.id/livou/tote',
      tiktokLink: 'https://www.tiktok.com/shop/livou-tote',
      picName: 'Budi',
    })
    const row = (await db.select().from(products).where(eq(products.id, id)))[0]
    expect(row.tiktokLink).toBe('https://www.tiktok.com/shop/livou-tote')
    expect(row.picName).toBe('Budi')
  })
})

describe('photo_products (featured products per content, ADR-0008)', () => {
  /** One registered product + one library asset to attach it to. */
  async function seedProductAndPhoto(db: Awaited<ReturnType<typeof createTestDb>>) {
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Yellow Dress',
      photoFilename: 'p.jpg',
      shopeeLink: 'https://shopee.co.id/livou/dress',
      tiktokLink: 'https://www.tiktok.com/shop/livou-dress',
      picName: 'Andi',
    })
    const contentId = nanoid()
    await db.insert(contents).values({ id: contentId, filename: 'x.jpg' })
    return { productId, contentId }
  }

  it('stores ordered featured products with their snapshots; position defaults to 1', async () => {
    const db = await createTestDb()
    const { productId, contentId } = await seedProductAndPhoto(db)
    await db.insert(contentProducts).values([
      { id: nanoid(), contentId, productId, productName: 'Yellow Dress', brand: 'Livou', shopeeLink: 'https://shopee.co.id/livou/dress', tiktokLink: 'https://www.tiktok.com/shop/livou-dress', affiliateLink: 'https://shopee.co.id/livou/dress' },
      { id: nanoid(), contentId, productId: null, position: 2, productName: 'Detached Product', brand: 'Livou', shopeeLink: 'https://shopee.co.id/old', affiliateLink: 'https://shopee.co.id/old' },
    ])

    const rows = await db
      .select()
      .from(contentProducts)
      .where(eq(contentProducts.contentId, contentId))
      .orderBy(asc(contentProducts.position))
    expect(rows.map((r) => r.position)).toEqual([1, 2])
    expect(rows[0].productName).toBe('Yellow Dress')
    expect(rows[0].affiliateLink).toBe('https://shopee.co.id/livou/dress') // mirror of shopee
    expect(rows[0].createdAt).toBeTruthy()
    // A row whose product was deleted (SET NULL) keeps its snapshot text.
    expect(rows[1].productId).toBeNull()
    expect(rows[1].productName).toBe('Detached Product')
  })

  it('cascades when the library asset is deleted', async () => {
    const db = await createTestDb()
    const { productId, contentId } = await seedProductAndPhoto(db)
    await db.insert(contentProducts).values({ id: nanoid(), contentId, productId, productName: 'Yellow Dress', brand: 'Livou', shopeeLink: 'https://s', affiliateLink: 'https://s' })

    await db.delete(contents).where(eq(contents.id, contentId))

    expect(await db.select().from(contentProducts)).toHaveLength(0)
  })

  it('sets productId NULL when the product is deleted but keeps the snapshot row', async () => {
    const db = await createTestDb()
    const { productId, contentId } = await seedProductAndPhoto(db)
    await db.insert(contentProducts).values({ id: nanoid(), contentId, productId, productName: 'Yellow Dress', brand: 'Livou', shopeeLink: 'https://s', affiliateLink: 'https://s' })

    await db.delete(products).where(eq(products.id, productId))

    const rows = await db.select().from(contentProducts)
    expect(rows).toHaveLength(1) // snapshot survives the delete…
    expect(rows[0].productId).toBeNull() // …with the live reference released
  })

  it('rejects rows whose product does not exist', async () => {
    const db = await createTestDb()
    const { contentId } = await seedProductAndPhoto(db)
    await expect(
      db.insert(contentProducts).values({ id: nanoid(), contentId, productId: 'no-such-product', productName: 'X', brand: 'Y', shopeeLink: 'https://s', affiliateLink: 'https://s' }),
    ).rejects.toThrow()
  })

  it('rejects rows whose library asset does not exist', async () => {
    const db = await createTestDb()
    await expect(
      db.insert(contentProducts).values({ id: nanoid(), contentId: 'no-such-photo', productName: 'X', brand: 'Y', shopeeLink: 'https://s', affiliateLink: 'https://s' }),
    ).rejects.toThrow()
  })
})

describe('product_photos (extra registration slides)', () => {
  it('stores ordered extra contents and selects them back by position', async () => {
    const db = await createTestDb()
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Yellow Dress',
      photoFilename: 'cover.jpg',
      shopeeLink: 'https://shopee.co.id/livou/dress',
      picName: 'Andi',
    })
    await db.insert(productPhotos).values([
      { id: nanoid(), productId, filename: 'slide-2.jpg', position: 1 },
      { id: nanoid(), productId, filename: 'slide-3.jpg', position: 2 },
      { id: nanoid(), productId, filename: 'slide-4.jpg', position: 3 },
    ])

    const rows = await db
      .select()
      .from(productPhotos)
      .where(eq(productPhotos.productId, productId))
      .orderBy(asc(productPhotos.position))
    expect(rows.map((r) => r.filename)).toEqual(['slide-2.jpg', 'slide-3.jpg', 'slide-4.jpg'])
    expect(rows[0].createdAt).toBeTruthy()
  })

  it('cascades when the product is deleted', async () => {
    const db = await createTestDb()
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Canvas Tote',
      photoFilename: 'cover.jpg',
      shopeeLink: 'https://shopee.co.id/livou/tote',
      picName: 'Budi',
    })
    await db.insert(productPhotos).values([
      { id: nanoid(), productId, filename: 'a.jpg', position: 1 },
      { id: nanoid(), productId, filename: 'b.jpg', position: 2 },
    ])

    await db.delete(products).where(eq(products.id, productId))

    expect(await db.select().from(productPhotos)).toHaveLength(0)
  })

  it('rejects rows whose product does not exist', async () => {
    const db = await createTestDb()
    await expect(
      db.insert(productPhotos).values({ id: nanoid(), productId: 'no-such-product', filename: 'x.jpg', position: 1 }),
    ).rejects.toThrow()
  })
})

describe('library model (jenis / photo_slides / unggahan re-point)', () => {
  it('defaults jenis to single_photo on plain photo inserts', async () => {
    const db = await createTestDb()
    const id = nanoid()
    await db.insert(contents).values({ id, filename: 'a.jpg' })
    const row = (await db.select().from(contents).where(eq(contents.id, id)))[0]
    expect(row.jenis).toBe('single_photo')
    expect(row.judul).toBeNull()
    expect(row.videoFilename).toBeNull()
  })

  it('stores carousel slides 2..N ordered by position and cascades on photo delete', async () => {
    const db = await createTestDb()
    const contentId = nanoid()
    await db.insert(contents).values({
      id: contentId,
      filename: 'cover.jpg', // slide 1
      jenis: 'carousel',
      judul: 'Katalog Lengkap',
    })
    await db.insert(contentSlides).values([
      { id: nanoid(), contentId, filename: 'slide-2.jpg', position: 2 },
      { id: nanoid(), contentId, filename: 'slide-3.jpg', position: 3 },
    ])

    const rows = await db
      .select()
      .from(contentSlides)
      .where(eq(contentSlides.contentId, contentId))
      .orderBy(asc(contentSlides.position))
    expect(rows.map((r) => r.filename)).toEqual(['slide-2.jpg', 'slide-3.jpg'])

    await db.delete(contents).where(eq(contents.id, contentId))
    expect(await db.select().from(contentSlides)).toHaveLength(0)
  })

  it('rejects slides whose photo does not exist', async () => {
    const db = await createTestDb()
    await expect(
      db.insert(contentSlides).values({ id: nanoid(), contentId: 'no-such-photo', filename: 'x.jpg', position: 2 }),
    ).rejects.toThrow()
  })

  it('refuses deleting a photo still referenced by an unggahan (restrict)', async () => {
    const db = await createTestDb()
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: '@livou', platform: 'threads' })
    const contentId = nanoid()
    await db.insert(contents).values({
      id: contentId,
      filename: '', // reel
      jenis: 'reel',
      judul: 'Video Viral',
      videoFilename: 'reel.mp4',
    })
    await db.insert(unggahans).values({
      id: nanoid(),
      contentId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://vt.tiktok.com/xyz',
      uploadedAt: '2026-08-06',
    })

    let refused = false
    try {
      await db.delete(contents).where(eq(contents.id, contentId))
    } catch {
      refused = true
    }
    expect(refused).toBe(true)

    await db.delete(unggahans)
    await db.delete(contents).where(eq(contents.id, contentId)) // now allowed
    expect(await db.select().from(contents)).toHaveLength(0)
  })

  it('rejects an unggahan pointing at a missing photo or social account', async () => {
    const db = await createTestDb()
    await expect(
      db.insert(unggahans).values({
        id: nanoid(),
        contentId: 'no-such-photo',
        platform: 'tiktok',
        socialAccountId: 'no-such-account',
        linkUpload: 'https://vt.tiktok.com/xyz',
        uploadedAt: '2026-08-06',
      }),
    ).rejects.toThrow()
  })
})

describe('account registry (unified accounts, ADR-0009)', () => {
  it('cascades Riwayat Akun rows when the account is deleted', async () => {
    const db = await createTestDb()
    const accountId = nanoid()
    await db.insert(accounts).values({ id: accountId, username: 'cascade.me' })
    await db.insert(accountHistory).values([
      { id: nanoid(), accountId, field: 'email', oldValue: null, newValue: 'a@b.id' },
      { id: nanoid(), accountId, field: 'pic', oldValue: null, newValue: 'Rina' },
    ])
    await db.delete(accounts).where(eq(accounts.id, accountId))
    expect(await db.select().from(accountHistory)).toHaveLength(0)
  })

  it('enforces the partial unique (platform, username) only for active rows', async () => {
    const db = await createTestDb()
    await db.insert(accounts).values({ id: nanoid(), platform: 'instagram', username: 'same.name' })
    // Same username on another platform is fine.
    await db.insert(accounts).values({ id: nanoid(), platform: 'tiktok', username: 'same.name' })
    // Archived row may share the login...
    const archivedId = nanoid()
    await db.insert(accounts).values({
      id: archivedId,
      platform: 'instagram',
      username: 'SAME.NAME',
      archivedAt: '2026-08-26T00:00:00.000Z',
    })
    // ...but a second ACTIVE row with the same login is rejected. (Case
    // variants are refused by the application layer's ilike check, not here.)
    await expect(
      db.insert(accounts).values({ id: nanoid(), platform: 'instagram', username: 'same.name' }),
    ).rejects.toThrow()
    await db.delete(accounts).where(eq(accounts.id, archivedId))
  })

  it('keeps legacy rows agent-commentable and new rows roleless by default', async () => {
    const db = await createTestDb()
    const legacy = { id: nanoid(), username: 'legacy.agent', dailyLimit: 25 }
    await db.insert(accounts).values(legacy)
    await db.insert(accounts).values({ id: nanoid(), platform: 'gmail', username: 'team@livou.id' })
    const rows = await db.select().from(accounts).orderBy(asc(accounts.createdAt))
    const byUser = Object.fromEntries(rows.map((r) => [r.username, r]))
    expect(byUser['legacy.agent'].dailyLimit).toBe(25)
    expect(byUser['legacy.agent'].platform).toBe('threads') // default from migration
    expect(byUser['team@livou.id'].dailyLimit).toBeNull()
  })
})

/**
 * Ticket 03 contract (ADR-0009): the registry migration (sad_tinkerer) folds
 * the two legacy account tables into the registry. Verified against a REAL
 * pre-state DB — the chain runs up to the entry right before it, legacy rows
 * are seeded, then it executes by hand. (Numbered 0021 after the merge
 * renumbered main's 0016–0018 behind this branch's own 0016–0018.)
 */
describe('migration sad_tinkerer — legacy account backfill (ADR-0009 contract)', () => {
  const BREAKPOINT = '--> statement-breakpoint'

  async function applyMigrationByTag(client: InstanceType<typeof PGlite>, tag: string) {
    const sql = readFileSync(`./drizzle/${tag}.sql`, 'utf8')
    for (const stmt of sql.split(BREAKPOINT)) {
      if (stmt.trim()) await client.exec(stmt)
    }
  }

  async function createPreStateDb() {
    const client = new PGlite()
    const journal = JSON.parse(readFileSync('./drizzle/meta/_journal.json', 'utf8')) as {
      entries: Array<{ tag: string }>
    }
    const idx = journal.entries.findIndex((e) => e.tag.endsWith('sad_tinkerer'))
    expect(idx).toBeGreaterThan(0)
    for (const { tag } of journal.entries.slice(0, idx)) await applyMigrationByTag(client, tag)
    return client
  }

  it('moves both legacy tables into accounts keeping ids, then repoints FKs', async () => {
    const client = await createPreStateDb()
    // Existing registry row whose handle WILL collide with a social row.
    // (created_at is explicit: its default lives in the app layer.)
    await client.exec(
      `INSERT INTO "accounts" ("id", "platform", "username", "created_at")
       VALUES ('reg1', 'threads', '@livougroup', '2026-08-01T00:00:00.000Z')`,
    )
    await client.exec(`
      INSERT INTO "social_accounts" ("id", "name", "platform", "handled_by", "notes", "created_at") VALUES
        ('soc1', '@livougroup', 'threads', 'staff', 'catatan lama', '2026-08-02T00:00:00.000Z'),
        ('soc2', '@rina', 'tiktok', 'agent', NULL, '2026-08-03T00:00:00.000Z'),
        ('soc3', 'dupe.akun', 'facebook', 'staff', NULL, '2026-08-03T01:00:00.000Z'),
        ('soc4', 'dupe.akun', 'facebook', 'staff', NULL, '2026-08-03T02:00:00.000Z');
      INSERT INTO "affiliate_accounts" ("id", "name", "platform", "status", "created_at") VALUES
        ('aff1', 'Rian Store', 'shopee', 'active', '2026-08-04T00:00:00.000Z'),
        ('aff2', '@rina', 'tiktok', 'active', '2026-08-05T00:00:00.000Z');
    `)

    const journal = JSON.parse(readFileSync('./drizzle/meta/_journal.json', 'utf8')) as {
      entries: Array<{ tag: string }>
    }
    const mRegistry = journal.entries.find((e) => e.tag.endsWith('sad_tinkerer'))!
    await applyMigrationByTag(client, mRegistry.tag)

    // Legacy tables are gone.
    await expect(client.exec(`SELECT * FROM "social_accounts"`)).rejects.toThrow()
    await expect(client.exec(`SELECT * FROM "affiliate_accounts"`)).rejects.toThrow()

    // Migrations after sad_tinkerer are additive to this contract — apply
    // them BEFORE any full-schema read/insert so the Drizzle rows match the
    // current table shape (e.g. 0024 adds accounts.pic_member_id).
    const idxRegistry = journal.entries.findIndex((e) => e.tag.endsWith('sad_tinkerer'))
    for (const { tag } of journal.entries.slice(idxRegistry + 1)) await applyMigrationByTag(client, tag)

    const db = drizzle(client, { schema })
    const rows = await db.select().from(accounts)
    // reg1 + soc1..soc4 + aff1 + aff2 + the two rows migration 0007 seeded
    // into affiliate_accounts (they ride the same backfill).
    expect(rows).toHaveLength(9)
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]))
    // Ids preserved; names/platform/flags carried over.
    expect(byId['reg1'].username).toBe('@livougroup') // untouched
    expect(byId['soc1'].username).toBe('@livougroup ·sosmed') // collision disambiguated
    expect(byId['soc1'].persona).toBe('catatan lama') // legacy notes land in persona
    expect(byId['soc2'].username).toBe('@rina')
    expect(byId['soc2'].handledBy).toBe('agent')
    expect(byId['soc2'].persona).toBeNull()
    expect(byId['aff1'].username).toBe('Rian Store')
    expect(byId['affiliate_livougroup_default_shopee']?.username).toBe('LivouGroup Default') // 0007 seed migrated too
    expect(byId['aff2'].username).toBe('@rina ·afiliasi') // cross-table collision
    // 0019 backfilled every legacy operator marking to 'human' (NOT NULL).
    expect(byId['aff2'].handledBy).toBe('human')
    // Legacy social table allowed exact duplicates (no unique constraint):
    // earliest keeps the handle, later ones get the suffix.
    expect(byId['soc3'].username).toBe('dupe.akun')
    expect(byId['soc4'].username).toBe('dupe.akun ·sosmed')
    for (const id of ['soc1', 'soc2', 'aff1', 'aff2']) {
      expect(byId[id].dailyLimit).toBeNull()
      expect(byId[id].archivedAt).toBeNull()
      expect(byId[id].passwordEncrypted).toBeNull()
    }

    // The repointed FKs accept migrated ids and still enforce integrity.
    await db.insert(contents).values({ id: 'ph1', filename: 'p.jpg' })
    await db.insert(unggahans).values({
      id: 'ug1',
      contentId: 'ph1',
      platform: 'tiktok',
      socialAccountId: 'soc2',
      linkUpload: 'https://www.tiktok.com/@rina/video/1',
      uploadedAt: '2026-08-26',
    })
    await db.insert(products).values({
      id: 'pr1',
      brand: 'Livou',
      name: 'Serum',
      photoFilename: 'p.jpg',
      shopeeLink: 'https://shopee.co.id/x',
      picName: 'Rian', // NOT NULL without a DB default
    })
    await db.insert(productAffiliateLinks).values({
      id: 'pl1',
      productId: 'pr1',
      affiliateAccountId: 'aff1',
      platform: 'shopee',
      link: 'https://s.shopee.co.id/x',
    })
    await expect(
      db.insert(productAffiliateLinks).values({
        id: 'pl2',
        productId: 'pr1',
        affiliateAccountId: 'no-such-account',
        platform: 'tiktok',
        link: 'https://vt.tiktok.com/x',
      }),
    ).rejects.toThrow()
  })
})
