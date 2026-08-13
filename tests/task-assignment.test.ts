import { describe, expect, it } from 'vitest'
import {
  AccountUsage,
  STALE_ASSIGNED_MS,
  isStaleAssigned,
  pickAccount,
} from '@/lib/task-assignment'

describe('pickAccount', () => {
  const acc = (id: string, dailyLimit: number, usedToday: number): AccountUsage => ({
    id,
    dailyLimit,
    usedToday,
  })

  it('picks the account with the most remaining capacity', () => {
    const result = pickAccount([acc('a', 50, 49), acc('b', 50, 10)])
    expect(result).toBe('b')
  })

  it('skips accounts that reached their daily limit', () => {
    const result = pickAccount([acc('a', 50, 50), acc('b', 50, 50), acc('c', 30, 29)])
    expect(result).toBe('c')
  })

  it('returns null when every account is at capacity', () => {
    expect(pickAccount([acc('a', 50, 50), acc('b', 10, 12)])).toBeNull()
  })

  it('returns null for empty list', () => {
    expect(pickAccount([])).toBeNull()
  })
})

describe('isStaleAssigned', () => {
  it('returns true when assigned longer than 1 hour ago', () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    expect(isStaleAssigned(twoHoursAgo)).toBe(true)
  })

  it('returns false for a recent assignment', () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    expect(isStaleAssigned(fiveMinAgo)).toBe(false)
  })

  it('returns false when assignedAt is null', () => {
    expect(isStaleAssigned(null)).toBe(false)
  })

  it('respects the injected now', () => {
    const assignedAt = '2026-08-13T00:00:00.000Z'
    const now = new Date(Date.parse(assignedAt) + STALE_ASSIGNED_MS + 1)
    expect(isStaleAssigned(assignedAt, now)).toBe(true)
  })
})
