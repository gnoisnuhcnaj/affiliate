import { describe, expect, it } from 'vitest'
import { stagesForPlatform, overallLabel } from '@/lib/publication-stages'
import { createBufferClient } from '@/lib/automate-tools/buffer'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, autoScheduleStages, contents, products, unggahans } from '@/db/schema'
import { reconcileInFlight } from '@/lib/publication-reconcile'

async function seedBundle() {
  const db = await createTestDb()
  await db.insert(contents).values({ id: 'c', filename: 'image.jpg' })
  await db.insert(accounts).values({ id: 'a', platform: 'threads', username: 'handle' })
  await db.insert(products).values({ id: 'product', name: 'Product', brand: 'Brand', shopeeLink: 'https://example.com', picName: 'PIC', photoFilename: 'product.jpg' })
  await db.insert(autoScheduleQueue).values({ id: 'q', contentId: 'c', platform: 'threads', accountId: 'a', caption: 'Edited root', productIds: '["product"]', scheduledFor: '2026-10-12' })
  await db.insert(autoScheduleStages).values({ id: 's', queueId: 'q', kind: 'main', status: 'progress', providerId: 'buffer', providerAccountId: 'ch', providerOrganizationId: 'org', externalId: 'p', submissionSnapshot: { version: 1, caption: 'Root', reply: 'Actual reply', publicationMode: 'threads_bundle', mediaKeys: ['image.jpg'], mediaUrls: ['https://example.com/image.jpg'], draftRevision: 1, providerId: 'buffer', channelId: 'ch', organizationId: 'org' } })
  return db
}

describe('Threads bundled publication', () => {
  it('stores verified actual reply once without an invented comment stage', async () => {
    const db = await seedBundle()
    const client = { submitMain: async () => { throw new Error('must not publish') }, fetchState: async () => ({ status: 'published' as const, releaseUrl: 'https://threads.net/@handle/post/1', publishedAt: '2026-10-12T00:00:00Z', threadTexts: ['Root', 'Actual reply'] }) }
    await reconcileInFlight(db, client, 'buffer', 'org')
    await reconcileInFlight(db, client, 'buffer', 'org')
    const publications = await db.select().from(unggahans)
    expect(publications).toHaveLength(1)
    expect(publications[0]).toMatchObject({ caption: 'Root', commentText: 'Actual reply' })
    expect(await db.select().from(autoScheduleStages)).toHaveLength(1)
  })
  it('does not call a root-only or provider-failed bundle safely retryable', async () => {
    const db = await seedBundle()
    await reconcileInFlight(db, { submitMain: async () => { throw new Error('must not publish') }, fetchState: async () => ({ status: 'published', releaseUrl: 'https://threads.net/@handle/post/1', publishedAt: null, threadTexts: ['Root'] }) }, 'buffer', 'org')
    expect((await db.select().from(autoScheduleStages))[0].status).toBe('unknown')
    expect(await db.select().from(unggahans)).toHaveLength(0)
    await reconcileInFlight(db, { submitMain: async () => { throw new Error('must not publish') }, fetchState: async () => ({ status: 'failed', releaseUrl: null, publishedAt: null }) }, 'buffer', 'org')
    expect((await db.select().from(autoScheduleStages))[0].status).toBe('unknown')
  })
  it('has one publication step while Facebook retains its comment step', () => {
    expect(stagesForPlatform('threads')).toEqual(['main'])
    expect(stagesForPlatform('facebook')).toEqual(['main', 'comment'])
    expect(overallLabel([{ kind: 'main', status: 'completed' }, { kind: 'comment', status: 'pending' }], 'threads').tone).toBe('done')
  })
  it('sends root media and the reply together in exactly one mutation', async () => {
    const calls: { query: string; variables: { input?: unknown } }[] = []
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)))
      return Response.json({ data: calls.length === 1 ? { channels: [{ id: 'ch', organizationId: 'org', service: 'threads', type: 'profile', serviceId: 'native', externalLink: 'https://threads.net/@handle' }] } : { createPost: { __typename: 'PostActionSuccess', post: { id: 'p', channelId: 'ch' } } } })
    }) as typeof fetch
    await createBufferClient({ apiKey: 'dummy', organizationId: 'org', fetchImpl }).submitPost({ accountId: 'ch', content: 'Root', reply: 'Reply https://example.com', mediaUrls: ['https://media.example/a.jpg'], scheduledAt: 'now' })
    expect(calls[1].variables.input).toMatchObject({ text: 'Root', metadata: { threads: { thread: [{ text: 'Root', assets: [{ image: { url: 'https://media.example/a.jpg' } }] }, { text: 'Reply https://example.com', assets: [] }] } } })
    expect(calls.filter((call) => call.query.includes('mutation'))).toHaveLength(1)
  })
})
