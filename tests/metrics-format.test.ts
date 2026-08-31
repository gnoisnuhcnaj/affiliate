import { describe, expect, it } from 'vitest'
import { formatDateTime } from '@/lib/format'
import {
  formatDeltaValue,
  formatMetricValue,
  formatRelativeTime,
  metricLabel,
  orderedMetricKeys,
} from '@/lib/metrics-format'

/**
 * Metric rendering for the /uploaded table. These helpers decide what a number
 * LOOKS like, so the assertions here intentionally target the shape (compact
 * Indonesian, Rupiah for revenue) rather than one exact string — the exact
 * glyphs depend on the ICU data available to the runtime.
 */
describe('orderedMetricKeys', () => {
  it('follows the preferred order regardless of object key order', () => {
    const keys = orderedMetricKeys({ revenue: 1, views: 2, likes: 3 })
    expect(keys).toEqual(['views', 'likes', 'revenue'])
  })

  it('appends unknown keys alphabetically after the known ones', () => {
    const keys = orderedMetricKeys({ zzz: 1, views: 2, aaa: 3 })
    expect(keys).toEqual(['views', 'aaa', 'zzz'])
  })

  it('skips preferred keys the payload does not carry', () => {
    expect(orderedMetricKeys({ likes: 1 })).toEqual(['likes'])
  })

  it('returns nothing for an empty payload', () => {
    expect(orderedMetricKeys({})).toEqual([])
  })
})

describe('formatMetricValue', () => {
  it('renders revenue as Rupiah', () => {
    const out = formatMetricValue('revenue', 1_250_000)
    expect(out).toMatch(/1\.250\.000/)
    expect(out).toMatch(/Rp|IDR/)
  })

  it('renders every other metric as a compact count, not Rupiah', () => {
    const out = formatMetricValue('views', 45_200)
    expect(out).not.toMatch(/Rp|IDR/)
    // Compact Indonesian: "45,2 rb" (or similar) — never the raw thousands.
    expect(out).not.toContain('45.200')
  })
})

describe('formatDeltaValue', () => {
  it('drops the sign — direction is shown by the arrow, not the number', () => {
    expect(formatDeltaValue(-320)).toBe(formatDeltaValue(320))
  })

  it('renders zero as a plain zero', () => {
    expect(formatDeltaValue(0)).toBe('0')
  })
})

describe('metricLabel', () => {
  it('maps known keys to Indonesian display labels', () => {
    expect(metricLabel('likes')).toBe('Like')
    expect(metricLabel('comments')).toBe('Komentar')
    expect(metricLabel('klikEtalase')).toBe('Klik Etalase')
  })

  it('falls back to the key itself when unknown', () => {
    expect(metricLabel('metrikBaru')).toBe('metrikBaru')
  })
})

describe('formatDateTime (from lib/format — the single home)', () => {
  it('returns the input unchanged when the date is unparseable', () => {
    // Guards against "Invalid Date" leaking into the table. This is the guard
    // that came along when the duplicate in metrics-format was merged here.
    expect(formatDateTime('bukan-tanggal')).toBe('bukan-tanggal')
    expect(formatDateTime('')).toBe('')
  })

  it('formats a real timestamp as an Indonesian medium date + short time', () => {
    expect(formatDateTime('2026-08-30T10:00:00+07:00')).toBe('30 Agu 2026, 10.00')
  })
})

describe('formatRelativeTime', () => {
  it('returns the input unchanged when the date is unparseable', () => {
    expect(formatRelativeTime('bukan-tanggal')).toBe('bukan-tanggal')
  })

  it('formats a real timestamp without throwing', () => {
    expect(formatRelativeTime('2026-08-30T10:00:00+07:00')).toBeTruthy()
  })
})
