import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { activityLog } from '@/db/schema'
import { logActivity } from '@/lib/activity-log'

describe('logActivity', () => {
  it('inserts event with JSON detail', async () => {
    const db = await createTestDb()
    await logActivity(db, 'heartbeat', { ok: true })
    const rows = await db.select().from(activityLog)
    expect(rows).toHaveLength(1)
    expect(rows[0].event).toBe('heartbeat')
    expect(JSON.parse(rows[0].detail ?? '{}')).toEqual({ ok: true })
  })

  it('allows empty detail', async () => {
    const db = await createTestDb()
    await logActivity(db, 'heartbeat')
    const rows = await db.select().from(activityLog)
    expect(rows[0].detail).toBeNull()
  })
})
