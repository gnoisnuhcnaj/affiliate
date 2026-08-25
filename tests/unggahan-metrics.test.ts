import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { desc, eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { contents, socialAccounts, teamMembers, unggahanMetrics, unggahans } from '@/db/schema'
import {
  completeRefresh,
  listQueuedRefresh,
  queueRefresh,
  recordSnapshot,
  updateCommerceMetrics,
} from '@/lib/api-unggahan-metrics'
import { parseUnggahanMetricsQueueInput, parseUnggahanMetricsReport } from '@/lib/api-inputs'

async function seedUnggahan(db: Awaited<ReturnType<typeof createTestDb>>, platform = 'tiktok') {
  const picId = nanoid()
  await db.insert(teamMembers).values({ id: picId, name: 'Rina', type: 'staff' })
  const contentId = nanoid()
  await db.insert(contents).values({ id: contentId, name: 'Poster', type: 'reel', videoFilename: 'v.mp4', picId })
  const accountId = nanoid()
  await db.insert(socialAccounts).values({ id: accountId, name: '@a', platform })
  const id = nanoid()
  await db.insert(unggahans).values({
    id,
    contentId,
    platform,
    socialAccountId: accountId,
    linkUpload: `https://www.${platform}.com/@a/video/1`,
    uploadedAt: '2026-08-25',
  })
  return id
}

describe('parseUnggahanMetricsReport (agent contract)', () => {
  it('requires an id and a non-empty numeric metrics object', () => {
    expect(parseUnggahanMetricsReport({}).ok).toBe(false)
    expect(parseUnggahanMetricsReport({ id: 'u1' }).ok).toBe(false)
    expect(parseUnggahanMetricsReport({ id: 'u1', metrics: {} }).ok).toBe(false)
    expect(parseUnggahanMetricsReport({ id: 'u1', metrics: { likes: 'banyak' } }).ok).toBe(false)
    expect(parseUnggahanMetricsReport({ id: 'u1', metrics: { likes: -3 } }).ok).toBe(false)
  })

  it('accepts arbitrary numeric platform keys and normalizes measuredAt', () => {
    const parsed = parseUnggahanMetricsReport({
      id: 'u1',
      metrics: { views: 1200, likes: 45, saves: 7 },
      measuredAt: '2026-08-25T10:00:00+07:00',
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.value.metrics.saves).toBe(7)
      expect(parsed.value.measuredAt).toBe(new Date('2026-08-25T10:00:00+07:00').toISOString())
    }
  })
})

describe('recordSnapshot — latest + delta in one operation', () => {
  it('first snapshot stores latest without delta', async () => {
    const db = await createTestDb()
    const id = await seedUnggahan(db)
    const result = await recordSnapshot(db, id, { views: 1000, likes: 50 }, 'agent')
    expect(result?.delta).toEqual({})
    const row = (await db.select().from(unggahans))[0]
    expect(row.latestMetrics).toEqual({ views: 1000, likes: 50 })
    expect(row.latestMeasuredAt).toBeTruthy()
  })

  it('second snapshot computes per-key delta against the previous one', async () => {
    const db = await createTestDb()
    const id = await seedUnggahan(db)
    await recordSnapshot(db, id, { views: 1000, likes: 50 }, 'agent')
    const second = await recordSnapshot(db, id, { views: 1500, likes: 40 }, 'agent')
    expect(second?.delta).toEqual({ views: 500, likes: -10 })

    const row = (await db.select().from(unggahans))[0]
    expect(row.latestMetrics).toEqual({ views: 1500, likes: 40 })
    expect(row.latestDelta).toEqual({ views: 500, likes: -10 })
  })

  it('keeps history newest-first and rejects unknown unggahan', async () => {
    const db = await createTestDb()
    const id = await seedUnggahan(db)
    await recordSnapshot(db, id, { views: 1 }, 'agent')
    await recordSnapshot(db, id, { views: 2 }, 'agent')
    const history = await db
      .select()
      .from(unggahanMetrics)
      .where(eq(unggahanMetrics.unggahanId, id))
      .orderBy(desc(unggahanMetrics.measuredAt))
    expect(history.map((h) => (h.metrics as Record<string, number>).views)).toEqual([2, 1])
    expect(await recordSnapshot(db, 'nope', { views: 3 }, 'agent')).toBeNull()
  })
})

describe('refresh queue — manual trigger, agent pull, report completes', () => {
  it('queued rows appear for the agent and clear on completion', async () => {
    const db = await createTestDb()
    const a = await seedUnggahan(db, 'instagram')
    const b = await seedUnggahan(db, 'threads')

    await queueRefresh(db, [a, b])
    let queued = await listQueuedRefresh(db)
    expect(new Set(queued.map((q) => q.id))).toEqual(new Set([a, b]))

    await completeRefresh(db, a)
    queued = await listQueuedRefresh(db)
    expect(queued.map((q) => q.id)).toEqual([b])
  })
})

describe('updateCommerceMetrics — manual dashboard input', () => {
  it('merges commerce keys into latest while keeping engagement numbers', async () => {
    const db = await createTestDb()
    const id = await seedUnggahan(db)
    await recordSnapshot(db, id, { views: 900, likes: 33 }, 'agent')

    const result = await updateCommerceMetrics(db, id, { sales: 4, klikEtalase: 120, revenue: 350000 })
    // engagement unchanged → zero delta; new commerce keys carry no delta yet
    expect(result?.delta).toEqual({ views: 0, likes: 0 })

    const row = (await db.select().from(unggahans))[0]
    expect(row.latestMetrics).toEqual({ views: 900, likes: 33, sales: 4, klikEtalase: 120, revenue: 350000 })

    // second input updates only commerce; engagement stays untouched
    await updateCommerceMetrics(db, id, { sales: 6 })
    const after = (await db.select().from(unggahans))[0]
    expect(after.latestMetrics).toMatchObject({ views: 900, sales: 6 })
    expect(after.latestDelta).toMatchObject({ sales: 2 })
  })

  it('rejects negative and non-numeric values', async () => {
    const db = await createTestDb()
    const id = await seedUnggahan(db)
    expect(await updateCommerceMetrics(db, id, { sales: -1 })).toBeNull()
    expect(await updateCommerceMetrics(db, id, { revenue: Number.NaN })).toBeNull()
  })
})

describe('agent queue/report round trip through the parsers', () => {
  it('report payload flows into recordSnapshot and clears the queue flag', async () => {
    const db = await createTestDb()
    const id = await seedUnggahan(db)
    await queueRefresh(db, [id])

    const parsed = parseUnggahanMetricsQueueInput({ ids: [id] })
    expect(parsed.ok).toBe(true)

    const report = parseUnggahanMetricsReport({ id, metrics: { views: 2500 } })
    expect(report.ok).toBe(true)
    if (report.ok) {
      await recordSnapshot(db, report.value.id, report.value.metrics, 'agent', report.value.measuredAt)
      await completeRefresh(db, report.value.id)
    }
    expect(await listQueuedRefresh(db)).toHaveLength(0)
    const row = (await db.select().from(unggahans))[0]
    expect(row.refreshStatus).toBe('idle')
    expect(row.latestMetrics).toEqual({ views: 2500 })
  })
})
