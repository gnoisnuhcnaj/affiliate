import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { stagedMediaUploads } from '@/db/schema'
import { requireOwnedStagedMedia } from '@/lib/staged-media'

describe('staged upload ownership', () => {
  it('rejects other staff, mismatched multipart IDs, and claimed/consumed sources', async () => {
    const db = await createTestDb()
    const key = 'staging/operation/video.mp4'
    await db.insert(stagedMediaUploads).values({ key, ownerId: 'staff', uploadId: 'multipart', status: 'ready', metadata: {} })
    expect((await requireOwnedStagedMedia(db, key, 'staff', 'multipart')).key).toBe(key)
    await expect(requireOwnedStagedMedia(db, key, 'other')).rejects.toThrow()
    await expect(requireOwnedStagedMedia(db, key, 'staff', 'wrong')).rejects.toThrow()
    await db.update(stagedMediaUploads).set({ operationId: 'registered', status: 'consumed' }).where(eq(stagedMediaUploads.key, key))
    await expect(requireOwnedStagedMedia(db, key, 'staff')).rejects.toThrow()
  })
})
