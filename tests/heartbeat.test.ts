import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { logActivity } from '@/lib/activity-log'
import { AGENT_ONLINE_WINDOW_MS, isAgentOnline, lastHeartbeatAt } from '@/lib/heartbeat'

describe('lastHeartbeatAt', () => {
  it('returns null when no heartbeat was logged', async () => {
    const db = await createTestDb()
    expect(await lastHeartbeatAt(db)).toBeNull()
  })

  it('returns the newest heartbeat timestamp', async () => {
    const db = await createTestDb()
    await logActivity(db, 'heartbeat')
    await logActivity(db, 'tasks_fetched') // non-heartbeat must be ignored
    const value = await lastHeartbeatAt(db)
    expect(value).toBeTruthy()
    expect(new Date(value!).getTime()).toBeGreaterThan(Date.now() - 60_000)
  })
})

describe('isAgentOnline', () => {
  const now = new Date('2026-08-13T12:00:00.000Z')

  it('is online when heartbeat is within the window', () => {
    const recent = new Date(now.getTime() - 30 * 60 * 1000).toISOString()
    expect(isAgentOnline(recent, now)).toBe(true)
  })

  it('is offline when heartbeat is older than the window', () => {
    const old = new Date(now.getTime() - (AGENT_ONLINE_WINDOW_MS + 1000)).toISOString()
    expect(isAgentOnline(old, now)).toBe(false)
  })

  it('is offline when there is no heartbeat at all', () => {
    expect(isAgentOnline(null, now)).toBe(false)
  })
})
