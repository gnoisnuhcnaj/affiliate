import { describe, expect, it } from 'vitest'
import { formatCount, localDayKey, timeAgo } from '@/lib/format'

describe('formatCount', () => {
  it('formats with id-ID thousands separator', () => {
    expect(formatCount(1234)).toBe('1.234')
    expect(formatCount(0)).toBe('0')
  })
})

describe('timeAgo', () => {
  const now = new Date('2026-08-13T12:00:00.000Z')

  it('under 1 minute: baru saja', () => {
    expect(timeAgo(new Date(now.getTime() - 30_000).toISOString(), now)).toBe('baru saja')
  })

  it('minutes', () => {
    expect(timeAgo(new Date(now.getTime() - 5 * 60_000).toISOString(), now)).toBe('5 menit lalu')
  })

  it('hours', () => {
    expect(timeAgo(new Date(now.getTime() - 3 * 60 * 60_000).toISOString(), now)).toBe('3 jam lalu')
  })

  it('over 24 hours falls back to a short date', () => {
    const result = timeAgo(new Date(now.getTime() - 3 * 24 * 60 * 60_000).toISOString(), now)
    expect(result).toMatch(/2026/)
  })
})

describe('localDayKey', () => {
  it('buckets by local time, not UTC (timezone-independent round trip)', () => {
    // Constructed in local time: the key must match the local calendar day
    // regardless of the machine's timezone.
    const earlyMorning = new Date(2026, 7, 13, 0, 30).toISOString()
    expect(localDayKey(earlyMorning)).toBe('2026-08-13')

    const lateNight = new Date(2026, 0, 31, 23, 59).toISOString()
    expect(localDayKey(lateNight)).toBe('2026-01-31')
  })
})
