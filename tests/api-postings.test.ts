import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, collections, hunts, postings, tasks } from '@/db/schema'
import { reportPosting } from '@/lib/api-postings'

async function seedAssignedTask(db: Awaited<ReturnType<typeof createTestDb>>) {
  const collectionId = nanoid()
  await db.insert(collections).values({
    id: collectionId,
    name: 'Outfit A',
    captionTemplate: 'Nice! {link}',
  })
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 50 })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, collectionId, huntId, status: 'assigned', accountId })
  return { collectionId, accountId, huntId, taskId }
}

describe('reportPosting', () => {
  it('records a posting, completes the task, and marks the hunt used', async () => {
    const db = await createTestDb()
    const { taskId, collectionId, accountId, huntId } = await seedAssignedTask(db)

    const ok = await reportPosting(db, {
      taskId,
      commentPermalink: 'https://threads.net/@agent.one/post/abc',
      captionUsed: 'Nice! https://example.com/aff',
      postedAt: '2026-08-13T07:00:00.000Z',
    })
    expect(ok).toBe(true)

    const rows = await db.select().from(postings)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      taskId,
      collectionId,
      accountId,
      targetPostUrl: 'https://threads.net/@x/post/1',
      commentPermalink: 'https://threads.net/@agent.one/post/abc',
      captionUsed: 'Nice! https://example.com/aff',
      postedAt: '2026-08-13T07:00:00.000Z',
    })

    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task?.status).toBe('done')

    const hunt = (await db.select().from(hunts).where(eq(hunts.id, huntId)))[0]
    expect(hunt?.status).toBe('used')
  })

  it('rejects when the task is not assigned', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssignedTask(db)
    await db.update(tasks).set({ status: 'done' }).where(eq(tasks.id, taskId))

    const ok = await reportPosting(db, {
      taskId,
      commentPermalink: 'https://threads.net/@agent.one/post/abc',
      captionUsed: 'x',
      postedAt: '2026-08-13T07:00:00.000Z',
    })
    expect(ok).toBe(false)
    expect(await db.select().from(postings)).toHaveLength(0)
  })

  it('rejects unknown task', async () => {
    const db = await createTestDb()
    const ok = await reportPosting(db, {
      taskId: 'nope',
      commentPermalink: 'x',
      captionUsed: 'x',
      postedAt: '2026-08-13T07:00:00.000Z',
    })
    expect(ok).toBe(false)
  })

  it('stores the target-post snapshot reported by the agent', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssignedTask(db)

    const ok = await reportPosting(db, {
      taskId,
      commentPermalink: 'https://threads.net/@agent.one/post/abc',
      captionUsed: 'Nice! https://example.com/aff',
      postedAt: '2026-08-13T07:00:00.000Z',
      targetSnapshot: {
        authorUsername: 'x',
        postText: 'OOTD hari ini',
        metrics: { likes: 1500, replies: 420, reposts: 120, quotes: 18 },
      },
    })
    expect(ok).toBe(true)

    const rows = await db.select().from(postings)
    expect(rows[0].targetSnapshot).toEqual({
      authorUsername: 'x',
      postText: 'OOTD hari ini',
      metrics: { likes: 1500, replies: 420, reposts: 120, quotes: 18 },
    })
  })

  it('drops malformed snapshot fields and keeps valid ones', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssignedTask(db)

    // Deliberately violates the snapshot shape (bad metric types, extra keys)
    // to prove the runtime normalizer drops bad data instead of storing it.
    const garbageSnapshot = {
      authorUsername: '  ',
      postText: 'isi postingan',
      metrics: { likes: 'banyak', replies: 1, reposts: 0, quotes: -1 },
      extra: 'field',
    } as unknown

    const ok = await reportPosting(db, {
      taskId,
      commentPermalink: 'https://threads.net/@agent.one/post/abc',
      captionUsed: 'x',
      postedAt: '2026-08-13T07:00:00.000Z',
      targetSnapshot: garbageSnapshot,
    })
    expect(ok).toBe(true)

    const rows = await db.select().from(postings)
    // Metrics are normalized field-by-field: valid ones survive, invalid ones drop.
    expect(rows[0].targetSnapshot).toEqual({ postText: 'isi postingan', metrics: { replies: 1, reposts: 0 } })
  })

  it('keeps partial metrics when the agent could not read every number', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssignedTask(db)

    const ok = await reportPosting(db, {
      taskId,
      commentPermalink: 'https://threads.net/@agent.one/post/abc',
      captionUsed: 'x',
      postedAt: '2026-08-13T07:00:00.000Z',
      targetSnapshot: { metrics: { likes: 42 } },
    })
    expect(ok).toBe(true)

    const rows = await db.select().from(postings)
    expect(rows[0].targetSnapshot).toEqual({ metrics: { likes: 42 } })
  })

  it('caps agent-reported postText length before storing', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssignedTask(db)

    const ok = await reportPosting(db, {
      taskId,
      commentPermalink: 'https://threads.net/@agent.one/post/abc',
      captionUsed: 'x',
      postedAt: '2026-08-13T07:00:00.000Z',
      targetSnapshot: { postText: 'a'.repeat(9999) },
    })
    expect(ok).toBe(true)

    const rows = await db.select().from(postings)
    expect(rows[0].targetSnapshot?.postText).toHaveLength(5000)
  })

  it('leaves targetSnapshot null when not reported (legacy report shape)', async () => {
    const db = await createTestDb()
    const { taskId } = await seedAssignedTask(db)

    const ok = await reportPosting(db, {
      taskId,
      commentPermalink: 'https://threads.net/@agent.one/post/abc',
      captionUsed: 'x',
      postedAt: '2026-08-13T07:00:00.000Z',
    })
    expect(ok).toBe(true)

    const rows = await db.select().from(postings)
    expect(rows[0].targetSnapshot).toBeNull()
  })
})
