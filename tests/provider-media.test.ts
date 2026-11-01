import { afterEach, describe, expect, it, vi } from 'vitest'
import { toStageClient } from '@/lib/automate-tools/stage-adapter'
import { contentMediaKeys } from '@/lib/publication-media'
import { createTestDb } from './helpers/test-db'
import { contents, contentSlides } from '@/db/schema'
import type { AutomateToolSubmitInput } from '@/lib/automate-tools/types'

afterEach(() => vi.unstubAllEnvs())
describe('publishing attachments', () => {
  it('forwards ordered object keys as public URLs instead of empty media', async () => {
    vi.stubEnv('S3_PUBLIC_URL', 'https://media.example')
    const submit = vi.fn(async (input: AutomateToolSubmitInput) => ({ postId: 'p', accountId: input.accountId }))
    const client = toStageClient({ listAccounts: async () => [], submitPost: submit, fetchPostState: async () => null })
    await client.submitMain({ accountId: 'ch', caption: 'Caption', mediaKeys: ['a.jpg', 'b.mp4'], scheduledAt: '2099-11-03T12:30:00.000Z' })
    expect(submit.mock.calls[0]?.[0].mediaUrls).toEqual(['https://media.example/a.jpg', 'https://media.example/b.mp4'])
    expect(submit.mock.calls[0]?.[0].scheduledAt).toBe('2099-11-03T12:30:00.000Z')
  })
  it('reads carousel order and chooses the reel video without inventing a cover attachment', async () => {
    const db = await createTestDb()
    await db.insert(contents).values([{ id: 'c', filename: 'cover.jpg', jenis: 'carousel' }, { id: 'r', filename: '', jenis: 'reel', videoFilename: 'reel.mp4' }])
    await db.insert(contentSlides).values([{ id: 's2', contentId: 'c', filename: 'slide2.jpg', position: 2 }, { id: 's3', contentId: 'c', filename: 'slide3.jpg', position: 3 }])
    expect(await contentMediaKeys(db, 'c')).toEqual(['cover.jpg', 'slide2.jpg', 'slide3.jpg'])
    expect(await contentMediaKeys(db, 'r')).toEqual(['reel.mp4'])
  })
})
