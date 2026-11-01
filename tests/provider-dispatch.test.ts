import { afterEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { accounts, autoSchedulePublications, autoScheduleQueue, autoScheduleStages, contents, contentProducts, products, productAffiliateLinks, unggahans } from '@/db/schema'
import { createTestDb } from './helpers/test-db'
import { PROVIDERS } from '@/lib/automate-tools/registry'
import { saveEngineCredential, engineScopeKey } from '@/lib/automate-tools/credentials'
import { appSettings, bufferConnections } from '@/db/schema'
import { dispatchQueueMain, reconcileProviders } from '@/lib/provider-dispatch'
import { ensureStages } from '@/lib/publication-stages'
import type { AutomateToolSubmitInput } from '@/lib/automate-tools/types'

const original = { ...PROVIDERS }
afterEach(() => { Object.assign(PROVIDERS, original); vi.unstubAllEnvs() })
async function seed(db: Awaited<ReturnType<typeof createTestDb>>) {
  vi.stubEnv('CREDENTIALS_SECRET', 'test-encryption')
  vi.stubEnv('S3_PUBLIC_URL', 'https://media.example')
  await db.insert(contents).values({ id: 'c', filename: 'image.jpg' })
  await db.insert(accounts).values([{ id: 'a', platform: 'threads', username: 'handle', automateTool: 'buffer', postnifyIntegrationId: 'ch', postnifyStatus: 'connected', automateToolNativeAccountId: 'native' }, { id: 'affiliate', platform: 'shopee', username: 'affiliate' }])
  await db.insert(products).values({ id: 'p', brand: 'Brand', name: 'Product', photoFilename: 'p.jpg', shopeeLink: 'https://shopee.ee/p', picName: 'PIC' })
  await db.insert(contentProducts).values({ id: 'cp', contentId: 'c', productId: 'p', productName: 'Product', brand: 'Brand', shopeeLink: 'https://shopee.ee/p', affiliateLink: 'https://shopee.ee/p', position: 1 })
  await db.insert(productAffiliateLinks).values({ id: 'aff', productId: 'p', platform: 'shopee', affiliateAccountId: 'affiliate', link: 'https://shopee.ee/affiliate' })
  await db.insert(autoSchedulePublications).values({ id: 'draft', contentId: 'c', caption: 'Caption', commentText: 'Comment' })
  await db.insert(autoScheduleQueue).values({ id: 'q', contentId: 'c', accountId: 'a', platform: 'threads', productIds: '["p"]', caption: 'Caption', scheduledFor: '2026-10-11' })
  await ensureStages(db, 'q', 'threads')
  await saveEngineCredential(db, 'buffer', 'dummy')
  await db.insert(appSettings).values({ key: engineScopeKey('buffer'), value: JSON.stringify({ organizationId: 'org', accountId: 'owner', name: 'Team', revision: 1 }) })
}

describe('account-selected provider dispatch and pinned reconciliation', () => {
  it('does not send through a stale credential revision when the connection changes during validation', async () => {
    const db = await createTestDb()
    await seed(db)
    const submit = vi.fn(async () => ({ postId: 'p', accountId: 'ch' }))
    PROVIDERS.buffer = { ...PROVIDERS.buffer!, createClient: () => ({
      listAccounts: async () => {
        await db.update(bufferConnections).set({ revision: 2 }).where(eq(bufferConnections.id, 'buffer-legacy'))
        return [{ id: 'ch', platform: 'threads', name: 'handle', profile: 'handle', nativeAccountId: 'native' }]
      }, submitPost: submit, fetchPostState: async () => null,
    }) }
    expect((await dispatchQueueMain(db, 'q', undefined, '2099-11-03T12:30:00.000Z')).ok).toBe(false)
    expect(submit).not.toHaveBeenCalled()
  })

  it('dispatches media through Buffer and still polls Buffer after the account is relinked', async () => {
    const db = await createTestDb()
    await seed(db)
    const submit = vi.fn(async (input: AutomateToolSubmitInput) => ({ postId: 'same-provider-id', accountId: input.accountId }))
    const bufferFetch = vi.fn(async () => ({ id: 'same-provider-id', status: 'published' as const, releaseId: null, releaseUrl: 'https://threads.net/@handle/post/1', publishedAt: '2026-10-11T00:00:00Z', threadTexts: ['Caption', 'Comment\n\nProduct: https://shopee.ee/affiliate'] }))
    const postnifyFetch = vi.fn(async () => null)
    PROVIDERS.buffer = { ...PROVIDERS.buffer!, createClient: () => ({ listAccounts: async () => [{ id: 'ch', platform: 'threads', name: 'handle', profile: 'handle', nativeAccountId: 'native' }], submitPost: submit, fetchPostState: bufferFetch }) }
    PROVIDERS.postnify = { ...PROVIDERS.postnify!, createClient: () => ({ listAccounts: async () => [], submitPost: async () => ({ postId: 'wrong', accountId: 'wrong' }), fetchPostState: postnifyFetch }) }
    expect((await dispatchQueueMain(db, 'q', undefined, '2099-11-03T12:30:00.000Z')).ok).toBe(true)
    expect(submit.mock.calls[0]?.[0]).toMatchObject({ accountId: 'ch', scheduledAt: '2099-11-03T12:30:00.000Z', mediaUrls: ['https://media.example/image.jpg'] })
    const [stage] = await db.select().from(autoScheduleStages).where(eq(autoScheduleStages.kind, 'main'))
    expect(stage).toMatchObject({ providerId: 'buffer', providerAccountId: 'ch', providerOrganizationId: 'org' })
    await db.update(accounts).set({ automateTool: 'postnify', postnifyIntegrationId: 'other' }).where(eq(accounts.id, 'a'))
    await reconcileProviders(db)
    expect(bufferFetch).toHaveBeenCalledWith('same-provider-id', 'ch')
    expect(postnifyFetch).not.toHaveBeenCalled()
    const [publication] = await db.select().from(unggahans)
    expect(publication).toMatchObject({ providerId: 'buffer', providerPostId: 'same-provider-id', providerAccountId: 'ch', providerOrganizationId: 'org', nativePostId: null })
    await reconcileProviders(db)
    expect(await db.select().from(unggahans)).toHaveLength(1)
  })
})
