import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, autoScheduleStages, contents } from '@/db/schema'
import { pruneOrphanQueueRows } from '@/lib/api-auto-schedule'
import { archiveAccount } from '@/lib/api-accounts'

/**
 * Pruning queue rows whose Akun has been retired — at the database, not just in
 * the rules.
 *
 * The rules are pinned in `queue-orphans.test.ts`; what these cover is the
 * write: that a row really disappears, that its stages go with it (the FK
 * cascades), and that archiving an Akun clears its rows in the same request
 * rather than waiting for someone to press Refresh.
 */

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedAccount(db: Db, archived = false): Promise<string> {
  const id = nanoid()
  await db.insert(accounts).values({
    id,
    platform: 'threads',
    username: `acct-${id.slice(0, 6)}`,
    archivedAt: archived ? new Date().toISOString() : null,
  })
  return id
}

async function seedRow(
  db: Db,
  accountId: string,
  status = 'pending',
): Promise<string> {
  const contentId = nanoid()
  await db.insert(contents).values({ id: contentId, filename: `pic-${contentId}.jpg` })
  const id = nanoid()
  await db.insert(autoScheduleQueue).values({
    id,
    contentId,
    platform: 'threads',
    accountId,
    caption: 'cek produk',
    productIds: '[]',
    scheduledFor: '2026-09-04',
    status,
  })
  return id
}

async function rowExists(db: Db, id: string): Promise<boolean> {
  const found = await db.select({ id: autoScheduleQueue.id }).from(autoScheduleQueue).where(eq(autoScheduleQueue.id, id))
  return found.length > 0
}

describe('pruneOrphanQueueRows', () => {
  it('deletes a row whose Akun is archived', async () => {
    const db = await createTestDb()
    const accountId = await seedAccount(db, true)
    const rowId = await seedRow(db, accountId)

    const removed = await pruneOrphanQueueRows(db)

    expect(removed).toBe(1)
    expect(await rowExists(db, rowId)).toBe(false)
  })

  it('leaves a row whose Akun is live', async () => {
    const db = await createTestDb()
    const accountId = await seedAccount(db, false)
    const rowId = await seedRow(db, accountId)

    expect(await pruneOrphanQueueRows(db)).toBe(0)
    expect(await rowExists(db, rowId)).toBe(true)
  })

  it('cascades the row’s stages away with it', async () => {
    // The FK is `onDelete: 'cascade'`, so a pruned row must not leave a stage
    // pointing at a queue row that no longer exists.
    const db = await createTestDb()
    const accountId = await seedAccount(db, true)
    const rowId = await seedRow(db, accountId)
    const stageId = nanoid()
    await db.insert(autoScheduleStages).values({ id: stageId, queueId: rowId, kind: 'main', status: 'pending' })

    await pruneOrphanQueueRows(db)

    const stages = await db.select().from(autoScheduleStages).where(eq(autoScheduleStages.queueId, rowId))
    expect(stages).toEqual([])
  })

  it('keeps an in-flight row so the engine result can still be reconciled', async () => {
    const db = await createTestDb()
    const accountId = await seedAccount(db, true)
    const rowId = await seedRow(db, accountId, 'progress')

    expect(await pruneOrphanQueueRows(db)).toBe(0)
    expect(await rowExists(db, rowId)).toBe(true)
  })

  it('keeps a completed row AND its stages', async () => {
    // The stages are the point: they are the only record of which steps were
    // done. Losing them makes "posting done, comment owed" look identical to
    // "both done", which is exactly what Threads/Facebook must not confuse.
    const db = await createTestDb()
    const accountId = await seedAccount(db, true)
    const rowId = await seedRow(db, accountId, 'completed')
    const mainId = nanoid()
    const commentId = nanoid()
    await db.insert(autoScheduleStages).values([
      { id: mainId, queueId: rowId, kind: 'main', status: 'completed' },
      { id: commentId, queueId: rowId, kind: 'comment', status: 'pending' },
    ])

    expect(await pruneOrphanQueueRows(db)).toBe(0)
    expect(await rowExists(db, rowId)).toBe(true)

    const stages = await db.select().from(autoScheduleStages).where(eq(autoScheduleStages.queueId, rowId))
    expect(stages).toHaveLength(2)
    expect(stages.find((s) => s.kind === 'comment')?.status).toBe('pending')
  })

  it('still removes a pending row whose Akun is archived', async () => {
    // The case the rule exists for: nothing recorded, and the identity that
    // would have done the work is retired, so it can never happen.
    const db = await createTestDb()
    const accountId = await seedAccount(db, true)
    const rowId = await seedRow(db, accountId, 'pending')

    expect(await pruneOrphanQueueRows(db)).toBe(1)
    expect(await rowExists(db, rowId)).toBe(false)
  })

  it('is a no-op on an empty queue', async () => {
    const db = await createTestDb()

    expect(await pruneOrphanQueueRows(db)).toBe(0)
  })
})

describe('archiveAccount', () => {
  it('clears the retired Akun’s queue rows in the same call', async () => {
    // This is the moment the orphan is created, so this is where it must be
    // cleared — otherwise the panel shows a row naming an account the registry
    // no longer offers, until someone happens to press Refresh.
    const db = await createTestDb()
    const accountId = await seedAccount(db, false)
    const rowId = await seedRow(db, accountId)

    const result = await archiveAccount(db, accountId)

    expect(result).toBe('ok')
    expect(await rowExists(db, rowId)).toBe(false)
  })

  it('leaves other accounts’ rows alone', async () => {
    const db = await createTestDb()
    const retiring = await seedAccount(db, false)
    const staying = await seedAccount(db, false)
    const doomed = await seedRow(db, retiring)
    const kept = await seedRow(db, staying)

    await archiveAccount(db, retiring)

    expect(await rowExists(db, doomed)).toBe(false)
    expect(await rowExists(db, kept)).toBe(true)
  })
})
