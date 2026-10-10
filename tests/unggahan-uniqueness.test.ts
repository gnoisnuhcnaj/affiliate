import { describe, expect, it } from 'vitest'
import { accounts, contents, products, unggahans } from '@/db/schema'
import { createUnggahan, updateUnggahan, UnggahanDuplicateError } from '@/lib/api-unggahan'
import { eq } from 'drizzle-orm'
import { readFileSync } from 'node:fs'
import { createTestDb } from './helpers/test-db'

async function seed(db: Awaited<ReturnType<typeof createTestDb>>) {
  await db.insert(contents).values({ id: 'c', filename: 'c.jpg' })
  await db.insert(accounts).values({ id: 'a', platform: 'threads', username: 'handle' })
  await db.insert(products).values({ id: 'p', name: 'Serum', brand: 'Livou', photoFilename: 'p.jpg', shopeeLink: 'https://shopee.ee/p', picName: 'Staff' })
}

const input = { contentId: 'c', platform: 'threads', socialAccountId: 'a', linkUpload: 'https://threads.net/@handle/post/1', productIds: ['p'] }

describe('one Unggahan per Content and platform', () => {
  it('enforces the invariant in the database, even for independent writers', async () => {
    const db = await createTestDb()
    await seed(db)
    await createUnggahan(db, input)
    await expect(db.insert(unggahans).values({ id: 'other', contentId: 'c', platform: 'threads', socialAccountId: 'a', linkUpload: input.linkUpload, uploadedAt: '2026-10-09' })).rejects.toThrow()
    expect(await db.select().from(unggahans)).toHaveLength(1)
  })

  it('returns one success and one domain conflict for concurrent creation', async () => {
    const db = await createTestDb()
    await seed(db)
    const results = await Promise.allSettled([createUnggahan(db, input), createUnggahan(db, input)])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const failure = results.find((result) => result.status === 'rejected')
    expect(failure?.status === 'rejected' ? failure.reason : null).toBeInstanceOf(UnggahanDuplicateError)
    expect(await db.select().from(unggahans)).toHaveLength(1)
  })

  it('maps a platform-change conflict without changing either record', async () => {
    const db = await createTestDb()
    await seed(db)
    await createUnggahan(db, input)
    const other = await createUnggahan(db, { ...input, platform: 'facebook' })
    await expect(updateUnggahan(db, other, { platform: 'threads' })).rejects.toBeInstanceOf(UnggahanDuplicateError)
    expect((await db.select().from(unggahans).where(eq(unggahans.id, other)))[0]?.platform).toBe('facebook')
  })

  it('refuses legacy duplicates during migration without deleting them', async () => {
    const db = await createTestDb()
    await seed(db)
    // Emulate the pre-0040 schema only in this isolated in-memory database.
    const { sql } = await import('drizzle-orm')
    await db.execute(sql.raw('DROP INDEX unggahans_content_platform_unique'))
    await db.insert(unggahans).values(['u1', 'u2'].map((id) => ({ id, contentId: 'c', platform: 'threads', socialAccountId: 'a', linkUpload: input.linkUpload, uploadedAt: '2026-10-09' })))
    const migration = readFileSync('drizzle/0040_cold_cammi.sql', 'utf8').split('--> statement-breakpoint')[0]!
    await expect(db.execute(sql.raw(migration))).rejects.toThrow()
    expect(await db.select().from(unggahans)).toHaveLength(2)
    // Restore the test schema for the shared per-file runtime.
    await db.delete(unggahans).where(eq(unggahans.id, 'u2'))
    await db.execute(sql.raw('CREATE UNIQUE INDEX unggahans_content_platform_unique ON unggahans(content_id, platform)'))
  })

  it('rolls back a publication when its product relations fail', async () => {
    const db = await createTestDb()
    await seed(db)
    await expect(createUnggahan(db, { ...input, productIds: ['missing-product'] })).rejects.toThrow()
    expect(await db.select().from(unggahans)).toHaveLength(0)
  })
})
