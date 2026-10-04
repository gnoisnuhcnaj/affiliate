import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { listEngineAccounts } from '@/lib/api-automate-tools'
import { saveEngineCredential } from '@/lib/automate-tools/credentials'
import { PROVIDERS } from '@/lib/automate-tools/registry'
import { AutomateToolError, type AutomateToolAccount, type AutomateToolClient } from '@/lib/automate-tools/types'

type Db = Awaited<ReturnType<typeof createTestDb>>

const PROVIDER = 'postnify'
const LIVE_KEY = 'pos_live_key'

beforeEach(() => {
  process.env.CREDENTIALS_SECRET = 'suite-secret'
  process.env.POSTNIFY_API_KEY = LIVE_KEY
})
afterEach(() => {
  delete process.env.CREDENTIALS_SECRET
  delete process.env.POSTNIFY_API_KEY
})

const account = (over: Partial<AutomateToolAccount> = {}): AutomateToolAccount => ({
  id: 'integ-1',
  platform: 'threads',
  name: 'arora.nathaly',
  profile: 'arora.nathaly',
  ...over,
})

/**
 * Swap in a fake client for the duration of one test, through the registry the
 * app actually reads. The alternative — vi.mock — is not used anywhere in this
 * repo; everything injects.
 */
function withClient(client: AutomateToolClient): void {
  PROVIDERS[PROVIDER] = {
    ...PROVIDERS[PROVIDER],
    createClient: (credential) => (credential ? client : null),
  }
}

function restoreProvider(): void {
  PROVIDERS[PROVIDER] = {
    ...PROVIDERS[PROVIDER],
    createClient: (credential) =>
      credential
        ? {
            listAccounts: async () => {
              throw new Error('real client should not be reachable in tests')
            },
            submitPost: async () => ({ postId: 'p', accountId: 'a' }),
            fetchPostState: async () => null,
          }
        : null,
  }
}

describe('listEngineAccounts', () => {
  it('lists the engine accounts for one platform', async () => {
    const db = await createTestDb()
    withClient({
      listAccounts: async () => [account({ id: 'integ-1' }), account({ id: 'integ-2', platform: 'facebook' })],
      submitPost: async () => ({ postId: 'p', accountId: 'a' }),
      fetchPostState: async () => null,
    })
    const result = await listEngineAccounts(db, PROVIDER, 'threads')
    expect(result).toEqual({ kind: 'ok', providerId: PROVIDER, accounts: [account({ id: 'integ-1' })] })
    restoreProvider()
  })

  it('reports an unconfigured engine when no key exists anywhere', async () => {
    const db = await createTestDb()
    delete process.env.POSTNIFY_API_KEY
    const result = await listEngineAccounts(db, PROVIDER, 'threads')
    expect(result).toEqual({ kind: 'unconfigured', providerId: PROVIDER })
  })

  it('reports an unknown provider rather than guessing one', async () => {
    const db = await createTestDb()
    expect(await listEngineAccounts(db, 'no-such-engine', 'threads')).toEqual({
      kind: 'unknown_provider',
      providerId: 'no-such-engine',
    })
  })

  it('answers an unsupported platform WITHOUT asking the engine', async () => {
    // A Shopee Akun must not cause a pointless round trip to an engine that
    // cannot post there — and that round trip can fail for reasons that have
    // nothing to do with Shopee.
    const db = await createTestDb()
    let asked = 0
    withClient({
      listAccounts: async (): Promise<AutomateToolAccount[]> => {
        asked += 1
        return []
      },
      submitPost: async () => ({ postId: 'p', accountId: 'a' }),
      fetchPostState: async () => null,
    })
    const result = await listEngineAccounts(db, PROVIDER, 'shopee')
    expect(result).toEqual({ kind: 'platform_unsupported', providerId: PROVIDER, platform: 'shopee' })
    expect(asked).toBe(0)
    restoreProvider()
  })

  it('reports an engine outage as engine_error, never as an empty list', async () => {
    // THE case this shape exists for. A dead engine rendered as `accounts: []`
    // reads as "this engine has no accounts", and the operator's response is to
    // re-link every account by hand after what was one outage.
    const db = await createTestDb()
    withClient({
      listAccounts: async () => {
        throw new AutomateToolError('Postnify tidak dapat dihubungi: ECONNRESET', true, PROVIDER)
      },
      submitPost: async () => ({ postId: 'p', accountId: 'a' }),
      fetchPostState: async () => null,
    })
    const result = await listEngineAccounts(db, PROVIDER, 'threads')
    expect(result).toMatchObject({ kind: 'engine_error', retryable: true })
    // The guarantee, asserted directly: an error result carries no field a
    // client could mistake for "this engine has zero accounts".
    expect(Object.keys(result)).not.toContain('accounts')
    restoreProvider()
  })

  it('distinguishes a bad key from an unreachable engine', async () => {
    // "Nobody put a key in yet" and "the key is wrong" have different fixes, and
    // collapsing them is the same mistake as collapsing unknown vs broken.
    const db = await createTestDb()
    withClient({
      listAccounts: async () => {
        throw new AutomateToolError('Postnify menolak permintaan (401): Invalid OAuth token', false, PROVIDER)
      },
      submitPost: async () => ({ postId: 'p', accountId: 'a' }),
      fetchPostState: async () => null,
    })
    const result = await listEngineAccounts(db, PROVIDER, 'threads')
    expect(result).toMatchObject({ kind: 'engine_error', retryable: false })
    restoreProvider()
  })

  it('reads the key the admin stored, not the one in the environment', async () => {
    // The end-to-end claim of the feature: saving a key in the app changes
    // which credential the engine is called with, with no deploy.
    const db = await createTestDb()
    let used = ''
    withClient({
      listAccounts: async (): Promise<AutomateToolAccount[]> => {
        return []
      },
      submitPost: async (input) => ({ postId: 'p', accountId: input.accountId }),
      fetchPostState: async () => null,
    })
    // The client only receives a resolved credential; capture it at the seam.
    PROVIDERS[PROVIDER] = {
      ...PROVIDERS[PROVIDER],
      createClient: (credential) => {
        used = credential?.secret ?? ''
        return {
          listAccounts: async () => [],
          submitPost: async () => ({ postId: 'p', accountId: 'a' }),
          fetchPostState: async () => null,
        }
      },
    }
    await saveEngineCredential(db, PROVIDER, 'pos_stored_in_app')
    await listEngineAccounts(db, PROVIDER, 'threads')
    expect(used).toBe('pos_stored_in_app')
    restoreProvider()
  })
})
