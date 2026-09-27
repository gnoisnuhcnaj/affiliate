import { describe, expect, it } from 'vitest'
import { formatWib, formatWibRecorded, formatWibStamp, parseManualTime, toDatetimeLocalValue } from '@/lib/wib-time'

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

  it('passes an instant that already carries a zone through unchanged', () => {
    // A correction, or any other writer, hands back the stored ISO form. The
    // old prefix regex matched its leading `T07:30`, re-read those digits as
    // WIB, and returned 00.30 — a seven-hour shift on a value that was
    // already correct (found 2026-09-25).
    expect(parseManualTime('2026-09-10T07:30:00.000Z')?.iso).toBe('2026-09-10T07:30:00.000Z')
    expect(parseManualTime('2026-09-10T14:30:00+07:00')?.iso).toBe('2026-09-10T07:30:00.000Z')
  })

  it('rejects junk instead of silently inventing a time', () => {
    expect(parseManualTime('besok pagi')).toBeNull()
    expect(parseManualTime('')).toBeNull()
    expect(parseManualTime('2026-13-99T99:99')).toBeNull()
    // A well-shaped impossible DAY: the date branch now guards NaN before
    // toISOString, which throws a RangeError rather than returning a string.
    expect(parseManualTime('2026-13-45')).toBeNull()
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

describe('formatWibStamp', () => {
  it('reads an instant as one WIB line, long month', () => {
    // 07:30Z is 14.30 WIB. Pinned so a timezone regression cannot pass silently.
    expect(formatWibStamp('2026-09-10T07:30:00.000Z')).toBe('10 September 2026, 14.30')
  })

  it('gives a day-only record the same shape, at the first minute of the day', () => {
    // The whole point: one line shape, so the panel's completed steps cannot
    // read as two different kinds of fact. 00.00 WIB, not the 07.00 that
    // `new Date('2026-09-10')` reaches through its UTC-midnight assumption.
    expect(formatWibStamp('2026-09-10')).toBe('10 September 2026, 00.00')
  })

  it('agrees with the queue row it sits beside, whatever the precision', () => {
    // Both spellings of a day are midnight WIB; both instants carry a clock.
    // Nothing may come back without a ", HH.MM" tail.
    for (const value of ['2026-09-10', '2026-09-10T00:00', '2026-09-10T07:30:00.000Z']) {
      expect(formatWibStamp(value)).toMatch(/^\d{1,2} \w+ \d{4}, \d{2}\.\d{2}$/)
    }
  })

  it('shows a placeholder rather than "Invalid Date" for missing values', () => {
    expect(formatWibStamp(null)).toBe('—')
    expect(formatWibStamp(undefined)).toBe('—')
    expect(formatWibStamp('nonsense')).toBe('—')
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

describe('formatWibRecorded', () => {
  it('shows the clock for a record that carries one', () => {
    // The two shapes a form actually posts: the wall clock straight from a
    // `datetime-local` input, and the zoned instant Manual writes. 13.00 WIB
    // is 06:00Z, so reading the instant without the zone would print 06.00.
    expect(formatWibRecorded('2026-09-10T13:00')).toBe('10 Sep 2026, 13.00')
    expect(formatWibRecorded('2026-09-10T06:00:00.000Z')).toBe('10 Sep 2026, 13.00')
  })

  it('leaves a day-only record as its day, with no invented hour', () => {
    // `uploaded_at` predates the clock for older rows. `new Date('2026-08-30')`
    // is UTC midnight, so anything that formats that string as an instant
    // prints "30 Agu 2026, 07.00" — a morning nobody ever recorded.
    expect(formatWibRecorded('2026-08-30')).toBe('30 Agu 2026')
    expect(formatWibRecorded('2026-08-30')).not.toContain('07.00')
  })

  it('resolves a day-only record in Jakarta, not in the reader timezone', () => {
    // Midnight WIB is 17:00Z the day before, so reading the bare date in any
    // other zone lands on the wrong calendar day.
    expect(formatWibRecorded('2026-09-10')).toBe('10 Sep 2026')
  })

  it('shows a placeholder rather than "Invalid Date" for missing values', () => {
    expect(formatWibRecorded(null)).toBe('—')
    expect(formatWibRecorded(undefined)).toBe('—')
    expect(formatWibRecorded('')).toBe('—')
    expect(formatWibRecorded('besok pagi')).toBe('—')
  })
})
