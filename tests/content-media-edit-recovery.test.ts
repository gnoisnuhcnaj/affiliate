import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { stagedMediaUploads } from '@/db/schema'
import { promoteEditedContentMedia } from '@/lib/content-media-edit'
import type { MediaObjectIdentity } from '@/lib/r2'

describe('edit media response-loss recovery', () => {
  it('reuses a verified copied object even when its ETag differs from multipart source', async () => {
    const db = await createTestDb()
    const source = 'staging/edit/source.mp4'
    await db.insert(stagedMediaUploads).values({ key: source, ownerId: 'staff', status: 'ready', metadata: {} })
    const objects = new Map<string, MediaObjectIdentity>([[source, { etag: 'multipart-2', size: 100, contentType: 'video/mp4' }]])
    const identity = async (key: string) => objects.get(key) ?? null
    const copy = vi.fn(async (_source: string, target: string) => { objects.set(target, { etag: 'copied-etag', size: 100, contentType: 'video/mp4', sourceEtag: 'multipart-2', sourceKey: source }); throw new Error('lost response') })
    await expect(promoteEditedContentMedia(db, '001-R', 'staff', new Set(), [source], { identity, copy })).rejects.toThrow('lost response')
    const result = await promoteEditedContentMedia(db, '001-R', 'staff', new Set(), [source], { identity, copy })
    expect(result.get(source)).toMatch(/^contents\/001-R\//)
    expect(copy).toHaveBeenCalledTimes(1)
    await expect(promoteEditedContentMedia(db, '002-R', 'staff', new Set(), [source], { identity, copy })).rejects.toThrow('Content lain')
  })
})
