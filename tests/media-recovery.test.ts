import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { reserveMediaRegistration, promoteMediaRegistration } from '@/lib/media-registration'

describe('media promotion recovery', () => {
  it('does not restart an uncertain remote copy merely because HEAD says missing', async () => {
    const db = await createTestDb()
    const source = 'staging/upload/source.jpg'
    await reserveMediaRegistration(db, 'uncertain-operation', 'staff', 'single_photo', 'same', [source])
    const identity = async (key: string) => key === source ? { etag: 'etag', size: 100, contentType: 'image/jpeg' } : null
    const copy = vi.fn(async () => { throw new Error('timeout') })
    await expect(promoteMediaRegistration(db, 'uncertain-operation', 'staff', { identity, copy })).rejects.toThrow('timeout')
    await expect(promoteMediaRegistration(db, 'uncertain-operation', 'staff', { identity, copy })).rejects.toThrow('perlu rekonsiliasi operator')
    expect(copy).toHaveBeenCalledTimes(1)
  })

  it('reconciles a lost copy response without copying again', async () => {
    const db = await createTestDb()
    const source = 'staging/upload/source.jpg'
    const reservation = await reserveMediaRegistration(db, 'recover-operation', 'staff', 'single_photo', 'same', [source])
    const target = reservation.snapshot.media[0].targetKey
    const objects = new Map([[source, { etag: 'etag', size: 100, contentType: 'image/jpeg' }]])
    const identity = async (key: string) => objects.get(key) ?? null
    const copy = vi.fn(async () => { objects.set(target, objects.get(source)!); throw new Error('lost copy response') })
    await expect(promoteMediaRegistration(db, 'recover-operation', 'staff', { identity, copy })).rejects.toThrow('lost copy response')
    await promoteMediaRegistration(db, 'recover-operation', 'staff', { identity, copy })
    expect(copy).toHaveBeenCalledTimes(1)
    objects.set(source, { etag: 'changed', size: 100, contentType: 'image/jpeg' })
    await expect(promoteMediaRegistration(db, 'recover-operation', 'staff', { identity, copy })).rejects.toThrow('Sumber media berubah')
  })
})
