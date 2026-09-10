import { describe, expect, it } from 'vitest'
import { formatWib, parseManualTime, toDatetimeLocalValue } from '@/lib/wib-time'

/**
 * A manual time must mean the same instant regardless of where the browser is.
 * These assertions are written as fixed UTC instants, so they fail loudly if
 * the code ever starts reading the machine's own timezone.
 */

describe('parseManualTime', () => {
  it('reads a datetime-local value as WIB, not as the machine timezone', () => {
    const parsed = parseManualTime('2026-09-10T14:30')

    // 14:30 WIB is 07:30Z. A local-time read would land somewhere else.
    expect(parsed?.iso).toBe('2026-09-10T07:30:00.000Z')
    expect(parsed?.precision).toBe('instant')
  })

  it('keeps a date-only value flagged as date precision', () => {
    const parsed = parseManualTime('2026-09-10')

    expect(parsed?.iso).toBe('2026-09-09T17:00:00.000Z')
    expect(parsed?.precision).toBe('date')
  })

  it('rejects junk instead of silently inventing a time', () => {
    expect(parseManualTime('besok pagi')).toBeNull()
    expect(parseManualTime('')).toBeNull()
    expect(parseManualTime('2026-13-99T99:99')).toBeNull()
  })
})

describe('formatWib', () => {
  it('renders a stored instant in Jakarta time with the zone named', () => {
    // id-ID separates the time with a dot, so the assertion matches that rather
    // than fighting the locale — the point is the wall clock, not the separator.
    expect(formatWib('2026-09-10T07:30:00.000Z')).toContain('14.30')
    expect(formatWib('2026-09-10T07:30:00.000Z')).toContain('WIB')
  })

  it('shows a placeholder rather than "Invalid Date" for missing values', () => {
    expect(formatWib(null)).toBe('—')
    expect(formatWib('nonsense')).toBe('—')
  })
})

describe('toDatetimeLocalValue', () => {
  it('round-trips a stored instant back to the same WIB wall-clock', () => {
    expect(toDatetimeLocalValue('2026-09-10T07:30:00.000Z')).toBe('2026-09-10T14:30')
  })

  it('returns empty for values that are not dates', () => {
    expect(toDatetimeLocalValue(null)).toBe('')
    expect(toDatetimeLocalValue('x')).toBe('')
  })
})
