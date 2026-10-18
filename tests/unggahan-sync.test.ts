import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { accounts, contents, unggahans } from '@/db/schema'
import { syncUnggahan } from '@/lib/unggahan-sync'
import { listSnapshots } from '@/lib/api-unggahan-metrics'

async function seed() {
  const db = await createTestDb()
  await db.insert(contents).values({ id: 'c', filename: 'image.jpg' })
  await db.insert(accounts).values({ id: 'a', platform: 'threads', username: 'handle' })
  await db.insert(unggahans).values({ id: 'u', socialAccountId: 'a', contentId: 'c', platform: 'threads', linkUpload: 'https://threads.net/@a/post/1', uploadedAt: '2026-10-11', providerId: 'buffer', providerPostId: 'p', providerAccountId: 'ch', providerOrganizationId: 'org', latestMetrics: { sales: 4 } })
  return db
}
const measurement = { availability: 'available', metrics: [{ type: 'views', name: 'Views', value: 0, unit: 'count' }], metricsUpdatedAt: '2026-10-10T00:00:00Z' }

describe('durable Unggahan sync', () => {
  it('persists a scoped successful snapshot including real zero and preserves commerce', async () => {
    const db = await seed()
    const result = await syncUnggahan(db, 'u', { read: async (row) => {
      expect(row).toMatchObject({ providerPostId: 'p', providerAccountId: 'ch', providerOrganizationId: 'org' })
      return measurement
    } })
    expect(result.status).toBe('success')
    const [row] = await db.select().from(unggahans).where(eq(unggahans.id, 'u'))
    expect(row.latestMetrics).toEqual({ views: 0, sales: 4 })
    expect(row.lastSyncStatus).toBe('success')
    expect(row.lastSyncAttemptAt).toBeTruthy()
    expect((await listSnapshots(db, 'u'))[0].source).toBe('buffer')
  })
  it('failed or unavailable reads preserve the previous successful snapshot', async () => {
    const db = await seed()
    await syncUnggahan(db, 'u', { read: async () => measurement })
    expect((await syncUnggahan(db, 'u', { read: async () => { throw new Error('private provider detail') } })).status).toBe('fail')
    expect((await syncUnggahan(db, 'u', { read: async () => ({ ...measurement, availability: 'unavailable', metrics: [] }) })).status).toBe('fail')
    const [row] = await db.select().from(unggahans)
    expect(row.latestMetrics).toEqual({ views: 0, sales: 4 })
    expect(row.lastSyncError).not.toContain('private')
    expect(await listSnapshots(db, 'u')).toHaveLength(1)
  })
  it('overlapping clicks share one provider read', async () => {
    const db = await seed()
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => { release = resolve })
    let calls = 0
    const first = syncUnggahan(db, 'u', { read: async () => { calls++; await gate; return measurement } })
    while (calls === 0) await new Promise((resolve) => setTimeout(resolve, 5))
    expect((await syncUnggahan(db, 'u', { read: async () => { calls++; return measurement } })).status).toBe('in_progress')
    release?.()
    await first
    expect(calls).toBe(1)
  })
  it('preserves commerce edits made during a provider read', async () => {
    const db = await seed()
    const { updateCommerceMetrics } = await import('@/lib/api-unggahan-metrics')
    await syncUnggahan(db, 'u', { read: async () => {
      await updateCommerceMetrics(db, 'u', { sales: 8 })
      return measurement
    } })
    expect((await db.select().from(unggahans))[0].latestMetrics).toEqual({ views: 0, sales: 8 })
  })
  it('rejects late completion before adding a stale snapshot', async () => {
    const db = await seed()
    const result = await syncUnggahan(db, 'u', { read: async () => {
      await db.update(unggahans).set({ syncToken: 'newer', lastSyncStatus: 'syncing' }).where(eq(unggahans.id, 'u'))
      return measurement
    } })
    expect(result.status).toBe('in_progress')
    expect(await listSnapshots(db, 'u')).toHaveLength(0)
  })
  it('queues Hermes without claiming completed success and refuses missing Buffer identity', async () => {
    const db = await seed()
    await db.update(unggahans).set({ providerId: null }).where(eq(unggahans.id, 'u'))
    expect((await syncUnggahan(db, 'u')).status).toBe('queued')
    await db.update(unggahans).set({ providerId: 'buffer', providerPostId: null }).where(eq(unggahans.id, 'u'))
    expect((await syncUnggahan(db, 'u')).status).toBe('fail')
    expect(await listSnapshots(db, 'u')).toHaveLength(0)
  })
})
