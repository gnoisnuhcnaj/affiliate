import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { collections, hunts, tasks } from '@/db/schema'
import { claimTask, failTask } from '@/lib/api-tasks'

async function seedTask(db: ReturnType<typeof createTestDb>, status: string) {
  const collectionId = nanoid()
  await db.insert(collections).values({
    id: collectionId,
    name: 'C',
    captionTemplate: 't',
    affiliateLink: 'https://example.com',
  })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: `https://threads.net/@x/${nanoid()}`, authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, collectionId, huntId, status })
  return taskId
}

describe('claimTask', () => {
  it('accepts an assigned task', async () => {
    const db = createTestDb()
    const taskId = await seedTask(db, 'assigned')
    expect(await claimTask(db, taskId)).toBe(true)
  })

  it('rejects a pending task', async () => {
    const db = createTestDb()
    const taskId = await seedTask(db, 'pending')
    expect(await claimTask(db, taskId)).toBe(false)
  })

  it('rejects an unknown task', async () => {
    const db = createTestDb()
    expect(await claimTask(db, 'nope')).toBe(false)
  })
})

describe('failTask', () => {
  it('marks an assigned task as failed with reason', async () => {
    const db = createTestDb()
    const taskId = await seedTask(db, 'assigned')
    expect(await failTask(db, taskId, 'post sudah dihapus')).toBe(true)
    const task = await db.select().from(tasks).where(eq(tasks.id, taskId)).get()
    expect(task?.status).toBe('failed')
    expect(task?.failureReason).toBe('post sudah dihapus')
  })

  it('rejects a task that is not assigned', async () => {
    const db = createTestDb()
    const taskId = await seedTask(db, 'done')
    expect(await failTask(db, taskId, 'x')).toBe(false)
  })
})
