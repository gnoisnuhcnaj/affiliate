import { describe, expect, it, vi } from 'vitest'
import { accounts, autoScheduleQueue, autoScheduleStages, contents } from '@/db/schema'
import { ensureStages, listStages } from '@/lib/publication-stages'
import { and, eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { buildWorkspacePayload } from '@/lib/workspace-server'

async function seedRows(db: Awaited<ReturnType<typeof createTestDb>>, count: number, offset = 0) {
  for (let i = offset; i < offset + count; i++) {
    await db.insert(contents).values({ id: `c${i}`, filename: `c${i}.jpg`, accountUsername: 'handle' })
    await db.insert(autoScheduleQueue).values({ id: `q${i}`, contentId: `c${i}`, accountId: 'a', platform: 'threads', scheduledFor: '2026-10-09', caption: 'Caption', productIds: '[]' })
  }
}

describe('Workspace payload batching', () => {
  it('keeps SELECT count constant when additional queue rows need stages', async () => {
    const db = await createTestDb()
    await db.insert(accounts).values({ id: 'a', platform: 'threads', username: 'handle' })
    await seedRows(db, 1)
    const selects = vi.spyOn(db, 'select')
    await buildWorkspacePayload(db)
    const initial = selects.mock.calls.length
    await seedRows(db, 5, 1)
    selects.mockClear()
    const payload = await buildWorkspacePayload(db)
    expect(payload.rows).toHaveLength(6)
    expect(payload.rows.every((row) => row.stages.length === 1)).toBe(true)
    expect(selects.mock.calls.length).toBe(initial)
    selects.mockRestore()
  })

  it('does not repair stages or materialize legacy connections for a View reader', async () => {
    const db = await createTestDb()
    await db.insert(accounts).values({ id: 'a', platform: 'threads', username: 'handle' })
    await seedRows(db, 1)
    const insert = vi.spyOn(db, 'insert')
    const update = vi.spyOn(db, 'update')
    const transaction = vi.spyOn(db, 'transaction')
    const payload = await buildWorkspacePayload(db, { readOnly: true })
    expect(payload.contents).toHaveLength(1)
    expect(payload.rows[0].stages).toEqual([])
    expect(insert).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(transaction).not.toHaveBeenCalled()
    insert.mockRestore()
    update.mockRestore()
    transaction.mockRestore()
  })

  it('handles concurrent stage repair without replacing completed work', async () => {
    const db = await createTestDb()
    await db.insert(accounts).values({ id: 'a', platform: 'threads', username: 'handle' })
    await seedRows(db, 1)
    await Promise.all([ensureStages(db, 'q0', 'threads'), ensureStages(db, 'q0', 'threads')])
    await db.update(autoScheduleStages).set({ status: 'completed', resultUrl: 'https://threads.net/post/1' }).where(and(eq(autoScheduleStages.queueId, 'q0'), eq(autoScheduleStages.kind, 'main')))
    await ensureStages(db, 'q0', 'threads')
    const stages = await listStages(db, ['q0'])
    expect(stages).toHaveLength(1)
    expect(stages.find((stage) => stage.kind === 'main')?.status).toBe('completed')
  })

  it('does not offer an archived account as available for a chosen handle', async () => {
    const db = await createTestDb()
    await db.insert(accounts).values({ id: 'retired', platform: 'threads', username: 'handle', archivedAt: '2026-10-01T00:00:00Z' })
    await db.insert(contents).values({ id: 'c', filename: 'c.jpg', accountUsername: '@HANDLE' })
    const payload = await buildWorkspacePayload(db)
    expect(payload.platformAccounts.c?.threads).toBe(false)
  })
})
