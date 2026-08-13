import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { collections, huntMetrics, hunts, tasks } from '@/db/schema'
import { reportHunt } from '@/lib/api-hunts'

const baseReport = () => ({
  postUrl: 'https://threads.net/@viral/post/1',
  authorUsername: 'viral',
  postText: 'ootd check!',
  metrics: { likes: 1200, replies: 340, reposts: 89, quotes: 12 },
})

describe('reportHunt', () => {
  it('creates a hunt with metrics', async () => {
    const db = createTestDb()
    const result = await reportHunt(db, baseReport())
    expect(result).toEqual({ created: true, alreadyUsed: false })

    const huntRows = await db.select().from(hunts)
    expect(huntRows).toHaveLength(1)
    const metricRows = await db.select().from(huntMetrics)
    expect(metricRows).toHaveLength(1)
    expect(metricRows[0].likes).toBe(1200)
  })

  it('dedupes by postUrl and adds new metrics on re-report', async () => {
    const db = createTestDb()
    await reportHunt(db, baseReport())
    const second = await reportHunt(db, { ...baseReport(), metrics: { likes: 2000, replies: 500, reposts: 100, quotes: 20 } })
    expect(second.created).toBe(false)

    expect(await db.select().from(hunts)).toHaveLength(1)
    expect(await db.select().from(huntMetrics)).toHaveLength(2)
  })

  it('reports alreadyUsed when the hunt was already targeted', async () => {
    const db = createTestDb()
    await reportHunt(db, baseReport())
    const hunt = await db.select().from(hunts).get()
    await db.update(hunts).set({ status: 'used' }).where(eq(hunts.id, hunt!.id))

    const result = await reportHunt(db, baseReport())
    expect(result.alreadyUsed).toBe(true)
  })

  it('auto-generates a pending task when an active collection exists', async () => {
    const db = createTestDb()
    const collectionId = nanoid()
    await db.insert(collections).values({
      id: collectionId,
      name: 'Outfit A',
      captionTemplate: 't {link}',
      affiliateLink: 'https://example.com',
    })

    await reportHunt(db, baseReport())
    const taskRows = await db.select().from(tasks)
    expect(taskRows).toHaveLength(1)
    expect(taskRows[0].collectionId).toBe(collectionId)
    expect(taskRows[0].status).toBe('pending')
  })

  it('accepts a report without metrics', async () => {
    const db = createTestDb()
    const result = await reportHunt(db, { postUrl: 'https://threads.net/@v/post/9', authorUsername: 'v' })
    expect(result.created).toBe(true)
    expect(await db.select().from(huntMetrics)).toHaveLength(0)
  })
})
