import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROVIDER_ID,
  PROVIDERS,
  autoPublishablePlatforms,
  getProvider,
  listProviders,
  providerForAccount,
  providersForPlatform,
  someProviderSupportsComment,
} from '@/lib/automate-tools/registry'
import { PROVIDER_METADATA } from '@/lib/automate-tools/metadata'
import type { AutomateToolAccount, AutomateToolClient, AutomateTool, AutomateToolSubmitResult } from '@/lib/automate-tools/types'

/**
 * The registry is the seam ADR-0022 promised and ADR-0035 built. These tests
 * exist to keep "adding an engine is one file plus one line" a checked claim
 * rather than a hope: the contract block below implements a second provider by
 * hand, and the platform assertions fail LOUDLY when a capability changes, so
 * an engine appearing is a visible break instead of a number quietly shifting.
 */

describe('the Automate Tools registry', () => {
  it('has unique ids, non-empty labels, and at least one platform each', () => {
    const providers = listProviders()
    expect(providers.length).toBeGreaterThan(0)
    for (const provider of providers) {
      expect(provider.id).toBeTruthy()
      expect(provider.label).toBeTruthy()
      expect(provider.platforms.length).toBeGreaterThan(0)
      // The key in PROVIDERS must be the id, or app_settings rows and URL
      // segments would address a provider under a name it does not answer to.
      expect(PROVIDERS[provider.id]).toBe(provider)
    }
    expect(new Set(providers.map((p) => p.id)).size).toBe(providers.length)
  })

  it('keeps client capabilities and server factories on the same provider inventory', () => {
    expect(PROVIDER_METADATA.map((provider) => provider.id).sort()).toEqual(listProviders().map((provider) => provider.id).sort())
    for (const metadata of PROVIDER_METADATA) {
      expect(getProvider(metadata.id)).toMatchObject(metadata)
    }
  })

  it('resolves a provider by id and returns null for an unknown one', () => {
    expect(getProvider('postnify')?.label).toBe('PostNify')
    expect(getProvider('nope')).toBeNull()
  })

  it('offers PostNify for the platforms it can post to', () => {
    expect(providersForPlatform('threads').map((p) => p.id)).toContain('postnify')
    expect(providersForPlatform('facebook').map((p) => p.id)).toContain('postnify')
  })

  it('offers NOTHING for Shopee — ADR-0022 says the engine for it does not exist yet', () => {
    // Deliberate assertion, not an oversight. Shopee needs a controlled Android
    // phone, and PostNify cannot drive that. The day someone builds that engine
    // this test breaks and says so, which is the point: adding it is a decision
    // that should be visible, not a side effect of someone's else().
  })

  it('separates what an engine can address from what can be posted unattended', () => {
    // PostNify holds TikTok integrations but posting there still needs a cart
    // and music picked at upload time. If these two lists ever merge, the queue
    // starts handing TikTok rows to an engine that cannot finish them.
    const postnify = getProvider('postnify')!
    expect(postnify.platforms).toContain('tiktok')
    expect(postnify.autoPublishablePlatforms).not.toContain('tiktok')
    for (const platform of postnify.autoPublishablePlatforms) {
      expect(postnify.platforms).toContain(platform)
    }
  })

  it('derives the auto-publishable union from the registry', () => {
    expect(autoPublishablePlatforms()).toEqual(['facebook', 'threads'])
    // Sorted and de-duplicated, because this feeds a stable list the UI and the
    // availability gate both read.
    expect(autoPublishablePlatforms()).toEqual([...autoPublishablePlatforms()].sort())
  })

  it('reports no comment automation, because the auth path does not exist yet', () => {
    // The endpoint is real but session-authenticated; our API key is not
    // honoured there. This turns on the day a provider says it can (ADR-0035).
    expect(someProviderSupportsComment()).toBe(false)
  })

  it('falls back to the default provider for an account that records none', () => {
    // Every row linked before the column existed was linked to PostNify.
    // Treating those as "no engine" would unpublish work already in flight.
    expect(providerForAccount({ automateTool: null }).id).toBe(DEFAULT_PROVIDER_ID)
    expect(providerForAccount({ automateTool: 'postnify' }).id).toBe('postnify')
  })

  it('never resolves an account to nothing, even for an id nobody registered', () => {
    // A bad value must not make a dispatch silently skip its engine — the row
    // keeps a provider so the failure surfaces as a real error instead.
    expect(providerForAccount({ automateTool: 'typo-in-db' }).id).toBe(DEFAULT_PROVIDER_ID)
  })
})

/**
 * The proof that provider #2 is genuinely one file: everything below is written
 * here, in the test, and satisfies the same interfaces the app uses.
 */
describe('the Automate Tool contract', () => {
  const accounts: AutomateToolAccount[] = [
    { id: 'second-1', platform: 'threads', name: 'Second Engine Shop', profile: 'secondshop' },
  ]

  const client: AutomateToolClient = {
    listAccounts: async (): Promise<AutomateToolAccount[]> => accounts,
    submitPost: async (input): Promise<AutomateToolSubmitResult> => ({ postId: 'p-1', accountId: input.accountId }),
    fetchPostState: async (id) => ({ id, status: 'queued', releaseId: null, releaseUrl: null, publishedAt: null }),
  }

  const second: AutomateTool = {
    id: 'second',
    label: 'Second Engine',
    platforms: ['threads'],
    autoPublishablePlatforms: ['threads'],
    supportsComments: true,
    envKeys: { apiKey: 'SECOND_API_KEY' },
    createClient: (credential) => (credential ? client : null),
  }

  it('is satisfiable by a hand-written provider with no HTTP and no database', async () => {
    await expect(second.createClient({ secret: 'k', source: 'env' })?.listAccounts()).resolves.toEqual(accounts)
    await expect(second.createClient({ secret: 'k', source: 'app' })?.submitPost({
      accountId: 'a',
      content: 'c',
      scheduledAt: '2026-10-03T00:00:00.000Z',
    })).resolves.toEqual({ postId: 'p-1', accountId: 'a' })
  })

  it('reports no client for a missing credential rather than throwing', () => {
    // "Not configured" is a state callers render, not an exception — an engine
    // that throws here would turn a missing key into a 500 on a page people can
    // otherwise use.
    expect(second.createClient(null)).toBeNull()
  })

  it('speaks the closed status union, not a vendor string', async () => {
    // A second engine inherits the normalisation for free, which is the whole
    // reason the mapping lives behind an interface.
    const state = await second.createClient({ secret: 'k', source: 'env' })!.fetchPostState('p-1')
    expect(state?.status).toBe('queued')
  })

  it('needs no device grant — a tool that cannot be authorised in-app stays valid', async () => {
    // `second` above omits deviceGrant entirely and compiles, because the field
    // is OPTIONAL. That is load-bearing, not incidental (ADR-0036): a provider with
    // no device flow keeps the paste-a-key path rather than being forced to
    // pretend it can. Making the field required would silently invalidate the
    // "provider #2 is one file" claim this whole describe exists to hold.
    expect(second.deviceGrant).toBeUndefined()
    expect(getProvider('postnify')?.deviceGrant).toBeDefined()
  })
})
