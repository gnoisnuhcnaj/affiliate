import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { eq } from 'drizzle-orm'
import { mediaRegistrationOperations, stagedMediaUploads } from '@/db/schema'
import { reserveMediaRegistration, promoteMediaRegistration, reconcileMediaRegistration } from '@/lib/media-registration'

describe('media promotion recovery', () => {
  it('recovers staging only when every owned uploaded object is verified', async () => {
    const db = await createTestDb()
    const key = 'staging/upload/source.jpg'
    const reserved = await reserveMediaRegistration(db, 'staging-operation', 'staff', 'single_photo', 'same', [key])
    await db.update(mediaRegistrationOperations).set({ status: 'staging' }).where(eq(mediaRegistrationOperations.id, reserved.operation.id))
    await db.insert(stagedMediaUploads).values({ key, ownerId: 'staff', status: 'uploading', metadata: { size: 100, mime: 'image/jpeg' } })
    expect(await reconcileMediaRegistration(db, reserved.operation.id, 'staff', async () => null)).toBe(false)
    expect(await reconcileMediaRegistration(db, reserved.operation.id, 'staff', async () => ({ etag: 'uploaded', size: 100, contentType: 'image/jpeg' }))).toBe(true)
    expect((await db.select().from(mediaRegistrationOperations))[0].status).toBe('reserved')
    expect((await db.select().from(stagedMediaUploads))[0].operationId).toBe(reserved.operation.id)
  })

  it('resumes untouched slots after verified partial promotion without restarting an uncertain copy', async () => {
    const db = await createTestDb()
    const reserved = await reserveMediaRegistration(db, 'partial-operation', 'staff', 'carousel', 'same', ['staging/upload/a.jpg', 'staging/upload/b.jpg'])
    const first = reserved.snapshot.media[0]
    first.sourceIdentity = { etag: 'source', size: 100, contentType: 'image/jpeg' }
    first.copyAttempted = true
    await db.update(mediaRegistrationOperations).set({ status: 'promoting', snapshot: reserved.snapshot }).where(eq(mediaRegistrationOperations.id, reserved.operation.id))
    const identity = async (key: string) => key.startsWith('staging/') ? { etag: 'source', size: 100, contentType: 'image/jpeg' } : key === first.targetKey ? { etag: 'copied', size: 100, contentType: 'image/jpeg', sourceEtag: 'source', sourceKey: first.sourceKey } : null
    expect(await reconcileMediaRegistration(db, reserved.operation.id, 'staff', identity)).toBe(true)
    expect((await db.select().from(mediaRegistrationOperations))[0].status).toBe('retryable')
  })

  it('reconciles a crashed operation only when every pinned target exists', async () => {
    const db = await createTestDb()
    const reserved = await reserveMediaRegistration(db, 'crashed-operation', 'staff', 'single_photo', 'same', ['staging/upload/source.jpg'])
    const item = reserved.snapshot.media[0]
    item.sourceIdentity = { etag: 'source-etag', size: 100, contentType: 'image/jpeg' }
    item.copyAttempted = true
    await db.update(mediaRegistrationOperations).set({ status: 'promoting', snapshot: reserved.snapshot }).where(eq(mediaRegistrationOperations.id, reserved.operation.id))
    expect(await reconcileMediaRegistration(db, reserved.operation.id, 'staff', async () => null)).toBe(false)
    expect(await reconcileMediaRegistration(db, reserved.operation.id, 'staff', async (key) => key === item.sourceKey ? { etag: 'source-etag', size: 100, contentType: 'image/jpeg' } : { etag: 'copied', size: 100, contentType: 'image/jpeg', sourceEtag: 'source-etag', sourceKey: item.sourceKey })).toBe(true)
    expect((await db.select().from(mediaRegistrationOperations))[0].status).toBe('ready_to_commit')
  })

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
