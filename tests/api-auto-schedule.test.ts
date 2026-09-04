import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, contentProducts, contents, unggahans } from '@/db/schema'
import {
  countActiveRowsForContent,
  deleteQueueRow,
  listQueueRows,
  recordCompletion,
  recordFailure,
  recordSubmission,
  upsertQueueRows,
  listIntegrationMappings,
  recordConnectionStatuses,
} from '@/lib/api-auto-schedule'

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedContent(db: Db): Promise<string> {
  const id = nanoid()
  await db.insert(contents).values({ id, filename: `pic-${id}.jpg` })
  await db.insert(contentProducts).values({
    id: nanoid(),
    contentId: id,
    productId: null,
    productName: 'Serum Glowing',
    brand: 'Livou',
    shopeeLink: 'https://shopee.ee/serum',
    tiktokLink: null,
    // Legacy mirror column, NOT NULL — mirrors the Shopee link.
    affiliateLink: 'https://shopee.ee/serum',
  })
  return id
}

async function seedAccount(db: Db, platform: string, username = 'janjushop'): Promise<string> {
  const id = nanoid()
  await db.insert(accounts).values({ id, platform, username })
  return id
}

const row = (contentId: string, accountId: string, platform: 'threads' | 'facebook' = 'threads') => ({
  contentId,
  platform,
  accountId,
  caption: 'Cek Serum Glowing di sini: https://shopee.ee/serum',
  productIds: [],
  scheduledFor: '2026-09-04',
  status: 'pending' as const,
  externalPostId: null,
  publishedUrl: null,
  failureReason: null,
})

describe('upsertQueueRows', () => {
  it('inserts new rows and leaves existing ones untouched', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')

    await upsertQueueRows(db, [row(contentId, accountId)])
    const afterFirst = await listQueueRows(db)
    expect(afterFirst).toHaveLength(1)
    const firstId = afterFirst[0]?.id

    // Re-running the build must not duplicate rows nor reset a row the user
    // has already acted on.
    await db.update(autoScheduleQueue).set({ caption: 'diedit' }).where(eq(autoScheduleQueue.id, String(firstId)))
    await upsertQueueRows(db, [row(contentId, accountId)])

    const afterSecond = await listQueueRows(db)
    expect(afterSecond).toHaveLength(1)
    expect(afterSecond[0]?.caption).toBe('diedit')
  })

  it('stores the account id explicitly, not the username', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads', 'some.name')
    await upsertQueueRows(db, [row(contentId, accountId)])
    const [stored] = await listQueueRows(db)
    expect(stored?.accountId).toBe(accountId)
  })
})

describe('recordSubmission', () => {
  it('moves a pending row to progress and keeps the engine post id', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    const [before] = await listQueueRows(db)

    await recordSubmission(db, String(before?.id), 'post-xyz')
    const [after] = await listQueueRows(db)
    expect(after?.status).toBe('progress')
    expect(after?.externalPostId).toBe('post-xyz')
  })
})

describe('recordCompletion', () => {
  it('records the URL and links the Unggahan created from the row', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    const [before] = await listQueueRows(db)

    const unggahanId = nanoid()
    await db.insert(unggahans).values({
      id: unggahanId,
      contentId,
      platform: 'threads',
      socialAccountId: accountId,
      linkUpload: 'https://www.threads.com/@janjushop/post/abc',
      uploadedAt: '2026-09-04',
    })

    await recordCompletion(db, String(before?.id), {
      publishedUrl: 'https://www.threads.com/@janjushop/post/abc',
      unggahanId,
    })
    const [after] = await listQueueRows(db)
    expect(after?.status).toBe('completed')
    expect(after?.publishedUrl).toBe('https://www.threads.com/@janjushop/post/abc')
    expect(after?.unggahanId).toBe(unggahanId)
  })
})

describe('recordFailure', () => {
  it('keeps the row visible with its reason', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    const [before] = await listQueueRows(db)

    await recordFailure(db, String(before?.id), 'engine down')
    const [after] = await listQueueRows(db)
    expect(after?.status).toBe('failed')
    expect(after?.failureReason).toBe('engine down')
  })
})

describe('countActiveRowsForContent', () => {
  it('counts only rows that are still in play', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const threads = await seedAccount(db, 'threads')
    const facebook = await seedAccount(db, 'facebook')
    await upsertQueueRows(db, [row(contentId, threads, 'threads'), row(contentId, facebook, 'facebook')])
    const rows = await listQueueRows(db)

    expect(await countActiveRowsForContent(db, contentId)).toBe(2)

    await recordCompletion(db, String(rows[0]?.id), {
      publishedUrl: 'https://www.threads.com/@janjushop/post/abc',
      unggahanId: null,
    })
    // Completed rows are history, not work — deleting the Content must not be
    // blocked by them.
    expect(await countActiveRowsForContent(db, contentId)).toBe(1)
  })
})

describe('deleteQueueRow', () => {
  it('removes the row', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db, 'threads')
    await upsertQueueRows(db, [row(contentId, accountId)])
    const [before] = await listQueueRows(db)

    await deleteQueueRow(db, String(before?.id))
    expect(await listQueueRows(db)).toHaveLength(0)
  })
})

describe('listIntegrationMappings', () => {
  it('returns the mapping for every non-archived account', async () => {
    const db = await createTestDb()
    const threads = await seedAccount(db, 'threads')
    const facebook = await seedAccount(db, 'facebook')
    const { accounts: accountsTable } = await import('@/db/schema')
    await db
      .update(accountsTable)
      .set({ postnifyIntegrationId: 'integ-9' })
      .where(eq(accountsTable.id, threads))

    // Only assert about the accounts THIS test seeded. createTestDb hands the
    // same database to every test in the file and they run concurrently, so
    // counting rows here would be counting other tests' leftovers.
    const mapped = await listIntegrationMappings(db)
    expect(mapped.find((m) => m.accountId === threads)?.integrationId).toBe('integ-9')
    // Unmapped accounts are included too — a sync has to be able to tell
    // "never linked" from "was linked and lost".
    expect(mapped.find((m) => m.accountId === facebook)?.integrationId).toBeNull()
  })

  it('excludes archived accounts', async () => {
    // Regression guard: a NULL comparison written as `= NULL` silently returns
    // nothing, which would make every sync a no-op instead of an error.
    const db = await createTestDb()
    const live_ = await seedAccount(db, 'threads')
    const gone = await seedAccount(db, 'facebook')
    const { accounts: accountsTable } = await import('@/db/schema')
    await db.update(accountsTable).set({ archivedAt: '2026-09-01T00:00:00.000Z' }).where(eq(accountsTable.id, gone))

    const mapped = await listIntegrationMappings(db)
    expect(mapped.map((m) => m.accountId)).toContain(live_)
    expect(mapped.map((m) => m.accountId)).not.toContain(gone)
  })
})

describe('recordConnectionStatuses', () => {
  it('writes status and time without touching the mapping', async () => {
    // A failed check must never unlink an account — one engine outage would
    // otherwise force re-linking every account by hand.
    const db = await createTestDb()
    const accountId = await seedAccount(db, 'threads')
    const { accounts: accountsTable } = await import('@/db/schema')
    await db.update(accountsTable).set({ postnifyIntegrationId: 'integ-1' }).where(eq(accountsTable.id, accountId))

    await recordConnectionStatuses(db, [
      { accountId, status: 'broken', checkedAt: '2026-09-04T00:00:00.000Z' },
    ])
    const [row] = await db.select().from(accountsTable).where(eq(accountsTable.id, accountId))
    expect(row?.postnifyStatus).toBe('broken')
    expect(row?.postnifyCheckedAt).toBe('2026-09-04T00:00:00.000Z')
    expect(row?.postnifyIntegrationId).toBe('integ-1')
  })
})
