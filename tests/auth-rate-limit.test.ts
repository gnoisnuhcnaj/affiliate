import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { reserveLoginAttempt } from '@/lib/auth/rate-limit'

describe('database-backed login limit', () => {
  it('reserves attempts atomically and isolates realm buckets', async () => {
    const db = await createTestDb()
    const results = await Promise.all(Array.from({ length: 12 }, () => reserveLoginAttempt(db, 'staff', 'same-name', 1000)))
    expect(results.filter(Boolean)).toHaveLength(8)
    expect(await reserveLoginAttempt(db, 'creator', 'same-name', 1000)).toBe(true)
    expect(await reserveLoginAttempt(db, 'staff', 'same-name', 1000 + 16 * 60_000)).toBe(true)
  })
})
