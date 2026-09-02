import { describe, expect, it } from 'vitest'
import {
  businessDateToday,
  businessDayKey,
  businessDaysSince,
  daysAgoIso,
  freshnessLabel,
  startOfTodayIso,
} from '@/lib/day-window'

/**
 * The business day is pinned to WIB (UTC+7) — never to the machine's local
 * zone. These run under whatever TZ the CI box happens to have, so every
 * assertion is written against fixed UTC instants.
 */

describe('startOfTodayIso', () => {
  it('is midnight WIB, i.e. 17:00Z the previous UTC day', () => {
    // 2026-08-30 in WIB spans 2026-08-29T17:00Z → 2026-08-30T17:00Z.
    const noonWib = new Date('2026-08-30T05:00:00.000Z') // 12:00 WIB
    expect(startOfTodayIso(noonWib)).toBe('2026-08-29T17:00:00.000Z')
  })

  it('keeps an early-morning WIB instant on the same WIB day', () => {
    // 00:30 WIB on 2026-08-30 is still 2026-08-29T17:30Z in UTC.
    const earlyWib = new Date('2026-08-29T17:30:00.000Z')
    expect(startOfTodayIso(earlyWib)).toBe('2026-08-29T17:00:00.000Z')
  })

  it('rolls to the next WIB day exactly at 17:00Z', () => {
    const atBoundary = new Date('2026-08-30T17:00:00.000Z') // 00:00 WIB, 31 Aug
    expect(startOfTodayIso(atBoundary)).toBe('2026-08-30T17:00:00.000Z')
  })

  it('does not depend on the machine timezone', () => {
    // A UTC instant that is 30 minutes past midnight WIB must never be bucketed
    // into the previous day the way local-midnight helpers would outside UTC+7.
    const instant = new Date('2026-08-29T17:30:00.000Z')
    expect(businessDayKey(startOfTodayIso(instant))).toBe('2026-08-30')
  })
})

describe('daysAgoIso', () => {
  const now = new Date('2026-08-30T05:00:00.000Z') // 12:00 WIB, 30 Aug

  it('shifts by calendar days at the WIB boundary', () => {
    expect(daysAgoIso(1, now)).toBe('2026-08-28T17:00:00.000Z')
    expect(daysAgoIso(7, now)).toBe('2026-08-22T17:00:00.000Z')
    expect(daysAgoIso(90, now)).toBe('2026-05-31T17:00:00.000Z')
  })

  it('day 0 equals startOfTodayIso', () => {
    expect(daysAgoIso(0, now)).toBe(startOfTodayIso(now))
  })

  it('stays on a WIB-midnight boundary across a month rollover', () => {
    // 1 March 2026 minus 1 day = 28 Feb (2026 is not a leap year).
    const marchFirst = new Date('2026-03-01T02:00:00.000Z') // 09:00 WIB
    expect(daysAgoIso(1, marchFirst)).toBe('2026-02-27T17:00:00.000Z')
  })

  it('never emits a time-of-day component other than 17:00Z', () => {
    for (const days of [0, 1, 13, 30, 90, 365]) {
      expect(daysAgoIso(days, now)).toMatch(/T17:00:00\.000Z$/)
    }
  })
})

describe('businessDateToday', () => {
  it('returns the WIB calendar date, not the UTC one', () => {
    // 2026-08-29T17:30Z is already 30 August in WIB but still 29 August in UTC —
    // the old `toISOString().slice(0, 10)` default got this window wrong.
    expect(businessDateToday(new Date('2026-08-29T17:30:00.000Z'))).toBe('2026-08-30')
    expect(businessDateToday(new Date('2026-08-29T16:30:00.000Z'))).toBe('2026-08-29')
  })

  it('is a bare YYYY-MM-DD date with no time component', () => {
    expect(businessDateToday(new Date('2026-01-01T00:00:00.000Z'))).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('businessDayKey', () => {
  it('buckets by WIB calendar date, not UTC', () => {
    // 2026-08-30T00:30 WIB is still 2026-08-29T17:30Z in UTC — slicing the UTC
    // string would bucket it as the 29th.
    expect(businessDayKey('2026-08-29T17:30:00.000Z')).toBe('2026-08-30')
    expect(businessDayKey('2026-08-29T16:30:00.000Z')).toBe('2026-08-29')
  })

  it('rolls over at 17:00Z', () => {
    expect(businessDayKey('2026-08-29T16:59:59.000Z')).toBe('2026-08-29')
    expect(businessDayKey('2026-08-29T17:00:00.000Z')).toBe('2026-08-30')
  })

  it('agrees with the day the boundary helper opens', () => {
    const now = new Date('2026-08-30T05:00:00.000Z')
    expect(businessDayKey(startOfTodayIso(now))).toBe('2026-08-30')
  })
})

describe('businessDaysSince', () => {
  // Noon WIB on 2026-08-30 — the reference "today" for the labels below.
  const now = new Date('2026-08-30T05:00:00.000Z')

  it('counts calendar days, not elapsed time', () => {
    // 23:59 WIB is the SAME business day, even though only a minute has passed.
    expect(businessDaysSince('2026-08-30T16:59:00.000Z', now)).toBe(0)
    expect(businessDaysSince('2026-08-29T16:59:00.000Z', now)).toBe(1)
  })

  it('flips exactly at WIB midnight, not at a fixed 24h', () => {
    // WIB day 2026-08-29 spans 2026-08-28T17:00Z → 2026-08-29T17:00Z, so the
    // 1-day boundary is crossed at 17:00Z on the 28th — not 24h after an instant.
    expect(businessDaysSince('2026-08-28T16:59:59.000Z', now)).toBe(2)
    expect(businessDaysSince('2026-08-28T17:00:00.000Z', now)).toBe(1)
  })

  it('returns Infinity for an unparseable date so callers can drop it', () => {
    expect(businessDaysSince('', now)).toBe(Number.POSITIVE_INFINITY)
    expect(businessDaysSince('bukan-tanggal', now)).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('freshnessLabel', () => {
  const now = new Date('2026-08-30T05:00:00.000Z')
  const at = (day: number, hourWib = 12) =>
    // Build a WIB instant, then hand it over as an ISO string (what the DB stores).
    new Date(`2026-08-${String(day).padStart(2, '0')}T${String(hourWib).padStart(2, '0')}:00:00+07:00`).toISOString()

  it('labels today New and yesterday Yesterday', () => {
    expect(freshnessLabel(at(30), now)).toBe('New')
    expect(freshnessLabel(at(29), now)).toBe('Yesterday')
  })

  it('keeps a late-night item New for the whole business day', () => {
    expect(freshnessLabel(at(30, 23), now)).toBe('New')
  })

  it('menyebut jumlah hari persis, bukan rentang', () => {
    // Pernah dikelompokkan jadi "3-7 days" — terbaca sebagai tebakan, duduk
    // sebelah "2 days" yang menyebut angka pasti.
    expect(freshnessLabel(at(28), now)).toBe('2 days')
    expect(freshnessLabel(at(27), now)).toBe('3 days')
    expect(freshnessLabel(at(24), now)).toBe('6 days')
    expect(freshnessLabel(at(23), now)).toBe('7 days') // day 7, still shown
  })

  it('disappears past the 7-day window', () => {
    expect(freshnessLabel(at(22), now)).toBeNull() // day 8
    expect(freshnessLabel(at(15), now)).toBeNull()
  })

  it('returns null for a missing or unparseable date', () => {
    expect(freshnessLabel(null, now)).toBeNull()
    expect(freshnessLabel('', now)).toBeNull()
    expect(freshnessLabel('bukan-tanggal', now)).toBeNull()
  })
})
