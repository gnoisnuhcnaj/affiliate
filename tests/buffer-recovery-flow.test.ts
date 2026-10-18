import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { accounts, appSettings, autoScheduleQueue, autoScheduleStages, contents, unggahans } from '@/db/schema'
import { confirmBufferRecovery, findBufferRecovery } from '@/lib/buffer-recovery'
import { engineScopeKey, saveEngineCredential } from '@/lib/automate-tools/credentials'
import { eq } from 'drizzle-orm'

const provider = vi.hoisted(() => ({ history: vi.fn(), state: vi.fn(), submit: vi.fn() }))
vi.mock('@/lib/automate-tools/buffer', () => ({
  readBufferPosts: provider.history,
  createBufferClient: () => ({ listAccounts: async () => [], submitPost: provider.submit, fetchPostState: provider.state }),
}))
beforeEach(() => vi.clearAllMocks())

describe('lost response recovery without republishing', () => {
  it('binds a confirmed existing post once, preserving edited drafts and never submitting again', async () => {
    const previous = process.env.CREDENTIALS_SECRET
    process.env.CREDENTIALS_SECRET = 'test-encryption'
    try {
      const db = await createTestDb()
      await db.insert(contents).values({ id: 'c', filename: 'image.jpg' })
      await db.insert(accounts).values({ id: 'a', platform: 'threads', username: 'handle' })
      await db.insert(autoScheduleQueue).values({ id: 'q', contentId: 'c', accountId: 'a', platform: 'threads', caption: 'Edited caption', productIds: '[]', scheduledFor: '2026-10-11' })
      await db.insert(autoScheduleStages).values({ id: 's', queueId: 'q', kind: 'main', status: 'unknown', attemptToken: 'attempt', providerId: 'buffer', providerAccountId: 'ch', providerOrganizationId: 'org', submittedAt: '2026-10-11T10:00:00Z', submissionSnapshot: { version: 1, caption: 'Actual caption', mediaKeys: ['image.jpg'], mediaUrls: ['https://media.example/image.jpg'], draftRevision: 2, providerId: 'buffer', channelId: 'ch', organizationId: 'org' } })
      await saveEngineCredential(db, 'buffer', 'dummy')
      await db.insert(appSettings).values({ key: engineScopeKey('buffer'), value: JSON.stringify({ organizationId: 'org', accountId: 'owner', name: 'Team', revision: 1 }) })
      provider.history.mockResolvedValue({ posts: [{ id: 'post', channelId: 'ch', organizationId: 'org', text: 'Actual caption', status: 'sent', createdAt: '2026-10-11T10:01:00Z', sentAt: '2026-10-11T10:02:00Z', externalLink: 'https://threads.net/@handle/post/1', assets: [{ source: 'https://cdn.example/rehost.jpg', type: 'image', mimeType: 'image/jpeg' }] }], nextCursor: null })
      provider.state.mockResolvedValue({ id: 'post', status: 'published', releaseId: null, releaseUrl: 'https://threads.net/@handle/post/1', publishedAt: '2026-10-11T10:02:00Z' })
      expect((await findBufferRecovery(db, 'q')).candidates[0]?.captionMatches).toBe(true)
      await expect(confirmBufferRecovery(db, { queueId: 'q', attemptToken: 'stale', postId: 'post' })).rejects.toThrow()
      await confirmBufferRecovery(db, { queueId: 'q', attemptToken: 'attempt', postId: 'post' })
      await confirmBufferRecovery(db, { queueId: 'q', attemptToken: 'attempt', postId: 'post' })
      const publications = await db.select().from(unggahans)
      expect(publications).toHaveLength(1)
      expect(publications[0]).toMatchObject({ caption: 'Actual caption', providerPostId: 'post' })
      expect(provider.submit).not.toHaveBeenCalled()
      expect((await db.select().from(autoScheduleStages).where(eq(autoScheduleStages.id, 's')))[0]?.status).toBe('completed')
    } finally {
      if (previous === undefined) delete process.env.CREDENTIALS_SECRET
      else process.env.CREDENTIALS_SECRET = previous
    }
  })
})
