import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, collections, hunts, postings, tasks } from '@/db/schema'
import { reportPosting } from '@/lib/api-postings'

async function seedAssignedTask(db: ReturnType<typeof createTestDb>) {
  const collectionId = nanoid()
  await db.insert(collections).values({
    id: collectionId,
    name: 'Outfit A',
    captionTemplate: 'Nice! {link}',
    affiliateLink: 'https://example.com/aff',
  })
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, username: 'agent.one' })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, collectionId, huntId, status: 'assigned', accountId })
  return { collectionId, accountId, huntId, taskId }
}

describe('reportPosting', () => {
  it('records a posting, completes the task, and marks the hunt used', async () => {
    const db = createTestDb()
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

    const task = await db.select().from(tasks).where(eq(tasks.id, taskId)).get()
    expect(task?.status).toBe('done')

    const hunt = await db.select().from(hunts).where(eq(hunts.id, huntId)).get()
    expect(hunt?.status).toBe('used')
  })

  it('rejects when the task is not assigned', async () => {
    const db = createTestDb()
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
    const db = createTestDb()
    const ok = await reportPosting(db, {
      taskId: 'nope',
      commentPermalink: 'x',
      captionUsed: 'x',
      postedAt: '2026-08-13T07:00:00.000Z',
    })
    expect(ok).toBe(false)
  })
})
