import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { tasks } from '@/db/schema'
import { claimTask, failTask } from '@/lib/api-tasks'
import { seedContent, seedHunt, seedTask } from './helpers/seed-content'

async function seedWithStatus(db: Awaited<ReturnType<typeof createTestDb>>, status: string) {
  const contentId = await seedContent(db)
  const huntId = await seedHunt(db)
  return seedTask(db, contentId, huntId, { status })
}

describe('claimTask', () => {
  it('accepts an assigned task', async () => {
    const db = await createTestDb()
    const taskId = await seedWithStatus(db, 'assigned')
    expect(await claimTask(db, taskId)).toBe(true)
  })

  it('rejects a pending task', async () => {
    const db = await createTestDb()
    const taskId = await seedWithStatus(db, 'pending')
    expect(await claimTask(db, taskId)).toBe(false)
  })

  it('rejects an unknown task', async () => {
    const db = await createTestDb()
    expect(await claimTask(db, 'nope')).toBe(false)
  })
})

describe('failTask', () => {
  it('marks an assigned task as failed with reason', async () => {
    const db = await createTestDb()
    const taskId = await seedWithStatus(db, 'assigned')
    expect(await failTask(db, taskId, 'post sudah dihapus')).toBe(true)
    const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(task?.status).toBe('failed')
    expect(task?.failureReason).toBe('post sudah dihapus')
  })

  it('rejects a task that is not assigned', async () => {
    const db = await createTestDb()
    const taskId = await seedWithStatus(db, 'done')
    expect(await failTask(db, taskId, 'x')).toBe(false)
  })
})
