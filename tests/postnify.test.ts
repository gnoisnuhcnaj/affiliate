import { describe, expect, it } from 'vitest'
import { createPostnifyClient } from '@/lib/automate-tools/postnify'
import {
  AutomateToolError,
  type AutomateToolAccount,
  type AutomateToolClient,
  type AutomateToolPostState,
  type AutomateToolSubmitInput,
  type AutomateToolSubmitResult,
} from '@/lib/automate-tools/types'

/**
 * Response shapes below are TRANSCRIBED from the live API — see
 * `.scratch/auto-schedule/findings-postnify-api.md`. They are deliberately
 * not simplified: the create endpoint returns a bare array, and the read
 * endpoint wraps its array in an object. A prettier invented shape would make
 * these tests pass while the real client failed in production.
 */

const CREATE_RESPONSE = [{ postId: 'cmtmpdldb003jo97c2gthcyvh', integration: 'cmtmp8u1y003io97c55me6l02' }]

const QUEUED_POST = {
  id: 'cmtmpdldb003jo97c2gthcyvh',
  content: 'Test integrasi Auto Posting - abaikan',
  publishDate: '2026-09-04T08:44:38.000Z',
  releaseURL: null,
  releaseId: null,
  state: 'QUEUE',
  intervalInDays: null,
  group: '806d1940-dc31-4fa9-8bc4-9232c75b2fa9',
  tags: [],
  integration: {
    id: 'cmtmp8u1y003io97c55me6l02',
    providerIdentifier: 'threads',
    name: 'arora.nathaly',
    picture: 'https://media.postnify.com/tkDe8IjqG8.jpeg',
  },
}

const PUBLISHED_POST = {
  ...QUEUED_POST,
  releaseURL: 'https://www.threads.com/@arora.nathaly/post/Dc2_KXoDje_',
  releaseId: '18103587319965204',
  state: 'PUBLISHED',
}

const INTEGRATIONS = [
  {
    id: 'cmtk39j3j002bo97ch7ecm65a',
    name: 'Style Cewek Mahal',
    identifier: 'tiktok',
    picture: 'https://media.postnify.com/JCxAPu0zlx.jpeg',
    disabled: false,
    profile: 'stylecewekmahal',
  },
  {
    id: 'cmtmp8u1y003io97c55me6l02',
    name: 'arora.nathaly',
    identifier: 'threads',
    picture: 'https://media.postnify.com/tkDe8IjqG8.jpeg',
    disabled: false,
    profile: 'arora.nathaly',
  },
]

/**
 * Stand-in for the network. Records what the client asked for so the test can
 * assert on the request, not just the parsing — the auth header and the
 * millisecond-bearing timestamps are both things that silently break.
 */
function fakeFetch(routes: Array<{ match: (url: string, init?: RequestInit) => boolean; respond: () => unknown }>) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const route = routes.find((r) => r.match(url, init))
    if (!route) return new Response(JSON.stringify({ error: 'unrouted' }), { status: 500 })
    return new Response(JSON.stringify(route.respond()), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return { fn: fn as unknown as typeof fetch, calls }
}

const client = (fetchImpl: typeof fetch) => createPostnifyClient({ apiKey: 'pos_test_key', fetchImpl })

describe('createPostnifyClient — listAccounts', () => {
  it("maps the engine payload to our AutomateToolAccount shape", async () => {
    const { fn } = fakeFetch([{ match: (u) => u.includes('/integrations'), respond: () => INTEGRATIONS }])
    const result = await client(fn).listAccounts()
    expect(result).toEqual([
      // The engine spells the platform `identifier`; the mapping to our
      // vocabulary is the client's job, not the caller's.
      { id: 'cmtk39j3j002bo97ch7ecm65a', platform: 'tiktok', name: 'Style Cewek Mahal', profile: 'stylecewekmahal' },
      { id: 'cmtmp8u1y003io97c55me6l02', platform: 'threads', name: 'arora.nathaly', profile: 'arora.nathaly' },
    ])
  })

  it('sends the API key raw in Authorization — not a Bearer scheme', async () => {
    const { fn, calls } = fakeFetch([{ match: (u) => u.includes('/integrations'), respond: () => INTEGRATIONS }])
    await client(fn).listAccounts()
    const headers = calls[0]?.init?.headers as Record<string, string>
    expect(headers.Authorization).toBe('pos_test_key')
    expect(headers.Authorization).not.toMatch(/^Bearer/)
  })
})

describe('createPostnifyClient — submitPost', () => {
  const input: AutomateToolSubmitInput = {
    accountId: 'cmtmp8u1y003io97c55me6l02',
    content: 'Halo dunia',
    scheduledAt: '2026-09-04T08:44:38.000Z',
  }

  it('returns the engine post id from the array response', async () => {
    const { fn } = fakeFetch([{ match: (u) => u.includes('/posts'), respond: () => CREATE_RESPONSE }])
    await expect(client(fn).submitPost(input)).resolves.toEqual({
      postId: 'cmtmpdldb003jo97c2gthcyvh',
      accountId: 'cmtmp8u1y003io97c55me6l02',
    })
  })

  it('posts to the public v1 posts endpoint with the integration nested', async () => {
    const { fn, calls } = fakeFetch([{ match: (u) => u.includes('/posts'), respond: () => CREATE_RESPONSE }])
    await client(fn).submitPost(input)
    expect(calls[0]?.url).toContain('/public/v1/posts')
    const body = JSON.parse(String(calls[0]?.init?.body))
    expect(body.type).toBe('schedule')
    expect(body.date).toBe('2026-09-04T08:44:38.000Z')
    expect(body.posts[0].integration).toEqual({ id: 'cmtmp8u1y003io97c55me6l02' })
    expect(body.posts[0].value[0].content).toBe('Halo dunia')
  })
})

describe('createPostnifyClient — fetchPostState', () => {
  it('unwraps the { posts: [...] } envelope', async () => {
    const { fn } = fakeFetch([{ match: (u) => u.includes('/posts'), respond: () => ({ posts: [PUBLISHED_POST] }) }])
    await expect(client(fn).fetchPostState('cmtmpdldb003jo97c2gthcyvh')).resolves.toEqual({
      id: 'cmtmpdldb003jo97c2gthcyvh',
      status: 'published',
      releaseId: '18103587319965204',
      releaseUrl: 'https://www.threads.com/@arora.nathaly/post/Dc2_KXoDje_',
      // This engine's read route carries no publish timestamp, and inventing
      // one is what the stage model exists to avoid.
      publishedAt: null,
    })
  })

  it('maps the engine lifecycle onto our own vocabulary', async () => {
    // The mapping lives in the provider and nowhere else, which is what keeps
    // a second engine from needing coordinated edits in the queue rules.
    const cases: Array<[string, string]> = [
      ['PUBLISHED', 'published'],
      ['QUEUE', 'queued'],
      ['FAILED', 'failed'],
      ['ERROR', 'failed'],
    ]
    for (const [engineState, ours] of cases) {
      const { fn } = fakeFetch([
        { match: (u) => u.includes('/posts'), respond: () => ({ posts: [{ ...QUEUED_POST, state: engineState }] }) },
      ])
      const state = await client(fn).fetchPostState('cmtmpdldb003jo97c2gthcyvh')
      expect(state?.status).toBe(ours)
    }
  })

  it('maps an unrecognised state to unknown — never to published or failed', async () => {
    // The load-bearing decision in this whole change. A state we cannot read is
    // not evidence of anything: calling it 'published' would let the queue mint
    // an Unggahan with a URL nobody received, and calling it 'failed' would
    // offer a retry for a post that may already be live. Waiting invents
    // nothing — the row waits in flight instead.
    const { fn } = fakeFetch([
      { match: (u) => u.includes('/posts'), respond: () => ({ posts: [{ ...QUEUED_POST, state: 'SOMETHING_NEW' }] }) },
    ])
    const state = await client(fn).fetchPostState('cmtmpdldb003jo97c2gthcyvh')
    expect(state?.status).toBe('unknown')
  })

  it('reports a queued post with a null URL — the case the queue must wait on', async () => {
    const { fn } = fakeFetch([{ match: (u) => u.includes('/posts'), respond: () => ({ posts: [QUEUED_POST] }) }])
    const state = await client(fn).fetchPostState('cmtmpdldb003jo97c2gthcyvh')
    expect(state?.status).toBe('queued')
    expect(state?.releaseUrl).toBeNull()
  })

  it('returns null when the post is no longer present', async () => {
    const { fn } = fakeFetch([{ match: () => true, respond: () => ({ posts: [] }) }])
    await expect(client(fn).fetchPostState('gone')).resolves.toBeNull()
  })

  it('sends startDate/endDate with milliseconds — the API rejects bare ISO seconds', async () => {
    const { fn, calls } = fakeFetch([{ match: () => true, respond: () => ({ posts: [QUEUED_POST] }) }])
    await client(fn).fetchPostState('cmtmpdldb003jo97c2gthcyvh')
    const query = new URL(String(calls[0]?.url)).searchParams
    expect(query.get('startDate')).toMatch(/\.\d{3}Z$/)
    expect(query.get('endDate')).toMatch(/\.\d{3}Z$/)
  })
})

describe('createPostnifyClient — failures', () => {
  it('marks a 5xx as retryable', async () => {
    const fn = (async () => new Response('boom', { status: 503 })) as unknown as typeof fetch
    await expect(client(fn).listAccounts()).rejects.toMatchObject({ retryable: true })
  })

  it('marks a 401 as not retryable', async () => {
    const fn = (async () => new Response('nope', { status: 401 })) as unknown as typeof fetch
    await expect(client(fn).listAccounts()).rejects.toMatchObject({ retryable: false })
  })

  it('marks a network throw as retryable', async () => {
    const fn = (async () => {
      throw new Error('ECONNRESET')
    }) as unknown as typeof fetch
    await expect(client(fn).listAccounts()).rejects.toBeInstanceOf(AutomateToolError)
  })

  it('treats a malformed success payload as a failure rather than returning junk', async () => {
    const fn = (async () => new Response(JSON.stringify({ unexpected: true }), { status: 200 })) as unknown as typeof fetch
    await expect(client(fn).listAccounts()).rejects.toBeInstanceOf(AutomateToolError)
  })
})

describe('createPostnifyClient — configuration', () => {
  it('refuses to run without an API key', () => {
    expect(() => createPostnifyClient({ apiKey: '   ', fetchImpl: fakeFetch([]).fn })).toThrow(/konfigurasi|configured|API key/i)
  })
})

// The contract the rest of the feature depends on: any engine can be swapped
// in as long as it satisfies this interface.
describe('AutomateToolClient contract', () => {
  it('is satisfied by a hand-written fake', async () => {
    const fake: AutomateToolClient = {
      listAccounts: async (): Promise<AutomateToolAccount[]> => [],
      submitPost: async (i: AutomateToolSubmitInput): Promise<AutomateToolSubmitResult> => ({
        postId: 'p1',
        accountId: i.accountId,
      }),
      fetchPostState: async (id: string): Promise<AutomateToolPostState | null> => ({
        id,
        status: 'published',
        releaseId: 'r1',
        releaseUrl: 'https://example.com/p/1',
        publishedAt: null,
      }),
    }
    await expect(fake.listAccounts()).resolves.toEqual([])
    await expect(fake.fetchPostState('p1')).resolves.toMatchObject({ status: 'published' })
  })
})
