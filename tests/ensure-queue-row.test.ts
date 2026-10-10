import { describe, expect, it } from 'vitest'
import { accounts, autoScheduleQueue, contents, unggahans } from '@/db/schema'
import { ensureQueueRowForPlatform } from '@/lib/api-auto-schedule'
import { listStages } from '@/lib/publication-stages'
import { createTestDb } from './helpers/test-db'

async function seed(db: Awaited<ReturnType<typeof createTestDb>>) {
  await db.insert(contents).values({ id: 'c', filename: 'c.jpg', accountUsername: 'handle' })
  await db.insert(accounts).values({ id: 'a', platform: 'threads', username: '@HANDLE' })
}

describe('platform recording without TikTok', () => {
  it('creates an idempotent pending row, never claiming an unpublished main post is complete', async () => {
    const db = await createTestDb()
    await seed(db)
    const id = await ensureQueueRowForPlatform(db, 'c', 'threads')
    expect(id).not.toBeNull()
    expect(await ensureQueueRowForPlatform(db, 'c', 'threads')).toBe(id)
    const [row] = await db.select().from(autoScheduleQueue)
    expect(row?.status).toBe('pending')
    expect(row?.unggahanId).toBeNull()
    expect((await listStages(db, [id!])).find((stage) => stage.kind === 'main')?.status).toBe('pending')
  })

  it('hydrates an existing pending queue after publication is recorded elsewhere', async () => {
    const db = await createTestDb()
    await seed(db)
    const id = await ensureQueueRowForPlatform(db, 'c', 'threads')
    await db.insert(unggahans).values({ id: 'u', contentId: 'c', platform: 'threads', socialAccountId: 'a', linkUpload: 'https://threads.net/@handle/post/1', uploadedAt: '2026-10-08' })
    expect(await ensureQueueRowForPlatform(db, 'c', 'threads')).toBe(id)
    const [row] = await db.select().from(autoScheduleQueue)
    expect(row?.unggahanId).toBe('u')
    expect((await listStages(db, [id!])).find((stage) => stage.kind === 'main')?.status).toBe('completed')
  })

  it('hydrates a previously recorded main publication for its later comment, without creating another Unggahan', async () => {
    const db = await createTestDb()
    await seed(db)
    await db.insert(unggahans).values({ id: 'u', contentId: 'c', platform: 'threads', socialAccountId: 'a', linkUpload: 'https://threads.net/@handle/post/1', uploadedAt: '2026-10-08' })
    const id = await ensureQueueRowForPlatform(db, 'c', 'threads')
    expect(id).not.toBeNull()
    const [row] = await db.select().from(autoScheduleQueue)
    expect(row?.unggahanId).toBe('u')
    const stages = await listStages(db, [id!])
    expect(stages.find((stage) => stage.kind === 'main')).toMatchObject({ status: 'completed', resultUrl: 'https://threads.net/@handle/post/1', timePrecision: 'date' })
    expect(stages.find((stage) => stage.kind === 'comment')?.status).toBe('pending')
    expect(await db.select().from(unggahans)).toHaveLength(1)
  })
})
