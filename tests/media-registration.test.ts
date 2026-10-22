import { describe, expect, it } from 'vitest'
import { reserveMediaRegistration, claimMediaPromotion } from '@/lib/media-registration'
import { createTestDb } from './helpers/test-db'

describe('durable media reservations', () => {
  it('pins code and targets on retry and allows only one promotion claim', async () => {
    const db = await createTestDb()
    const first = await reserveMediaRegistration(db, 'operation-one', 'staff', 'carousel', 'fingerprint', ['staging/upload/a.jpg', 'staging/upload/b.mp4'])
    const retry = await reserveMediaRegistration(db, 'operation-one', 'staff', 'carousel', 'fingerprint', ['staging/upload/a.jpg', 'staging/upload/b.mp4'])
    expect(retry.operation.contentCode).toBe(first.operation.contentCode)
    expect(retry.snapshot).toEqual(first.snapshot)
    expect(first.snapshot.media[0].targetKey).toContain(`contents/${first.operation.contentCode}/${first.operation.contentCode}_01_`)
    expect(await claimMediaPromotion(db, 'operation-one', 'other')).toBe(false)
    expect(await claimMediaPromotion(db, 'operation-one', 'staff')).toBe(true)
    expect(await claimMediaPromotion(db, 'operation-one', 'staff')).toBe(false)
    await expect(reserveMediaRegistration(db, 'operation-one', 'other', 'carousel', 'fingerprint', [])).rejects.toThrow()
    const second = await reserveMediaRegistration(db, 'operation-two', 'staff', 'reel', 'second', ['staging/upload/c.mp4'])
    expect(Number(second.operation.contentCode.split('-')[0])).toBeGreaterThan(Number(first.operation.contentCode.split('-')[0]))
  })
})
