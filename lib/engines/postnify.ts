/**
 * PostNify — the first engine implementation (ADR-0035).
 *
 * Everything the queue needs from a publishing engine goes through the
 * `EngineClient` interface, and that interface is INJECTED into the queue rules
 * (see lib/auto-schedule.ts). That is what lets the whole flow be tested with
 * a fake client — no HTTP, no DOM, no database — and it is what makes swapping
 * engines a matter of writing one new implementation rather than touching the
 * page or the schema.
 *
 * The response shapes below are NOT invented. They were recorded from the live
 * API on 2026-09-04 and are written up in
 * `.scratch/auto-schedule/findings-postnify-api.md`. Two of them are
 * counter-intuitive, and guessing them is the fastest way to write a test that
 * passes while the production code is wrong:
 *
 *   - creating a post returns an ARRAY of `{ postId, integration }` — no URL
 *   - reading posts returns an OBJECT wrapping the array: `{ posts: [...] }`
 */

import {
  EngineError,
  type EngineAccount,
  type EngineClient,
  type EnginePostState,
  type EnginePostStatus,
  type EngineProvider,
  type EngineSubmitInput,
  type EngineSubmitResult,
} from './types'

/** Registry key. Also the `app_settings` key suffix and the URL segment. */
const PROVIDER_ID = 'postnify'

/** Default base URL. Overridable so a self-hosted engine can be pointed at. */
export const DEFAULT_POSTNIFY_API_URL = 'https://platform.postnify.com/api'

/**
 * Is the engine configured?
 *
 * Auto Schedule's read paths must degrade rather than throw when the key is
 * absent — an unconfigured engine should show an empty queue with an
 * explanation, not a 500 on a page people can otherwise use.
 */
export function postnifyConfigured(): boolean {
  return Boolean(process.env.POSTNIFY_API_KEY?.trim())
}

/**
 * Build the live client from the environment, or return null when the engine
 * has not been configured.
 *
 * Following the pattern `lib/r2.ts` uses for object storage: one place reads
 * the environment, and callers decide what an absent service means for them.
 */
export function getPostnifyClient(): EngineClient | null {
  const apiKey = process.env.POSTNIFY_API_KEY?.trim()
  if (!apiKey) return null
  return createPostnifyClient({
    apiKey,
    apiUrl: process.env.POSTNIFY_API_URL?.trim() || undefined,
  })
}

export interface PostnifyClientConfig {
  apiKey: string
  /**
   * Injected so the client is testable without a network. Left unset in
   * production, where the platform's global fetch is used.
   */
  fetchImpl?: typeof fetch
  apiUrl?: string
}

/**
 * Build the real HTTP client.
 *
 * Only this function touches the network; everything else in the feature talks
 * to the `EngineClient` interface, which is what makes the engine swappable.
 */
export function createPostnifyClient(config: PostnifyClientConfig): EngineClient {
  const apiKey = config.apiKey?.trim()
  if (!apiKey) {
    throw new EngineError('POSTNIFY_API_KEY belum dikonfigurasi di server', false, PROVIDER_ID)
  }
  const base = (config.apiUrl?.trim() || DEFAULT_POSTNIFY_API_URL).replace(/\/+$/, '')
  const doFetch = config.fetchImpl ?? fetch

  /**
   * One request, two failure classes.
   *
   * A transport throw is retryable — the network may come back. A 4xx is not:
   * the same request will be rejected the same way, so retrying would only
   * delay the report. 5xx is retryable for the opposite reason.
   */
  const request = async (path: string, init?: RequestInit): Promise<unknown> => {
    let response: Response
    try {
      response = await doFetch(`${base}${path}`, {
        ...init,
        // Raw key — verified against the live API (findings, 2026-09-04).
        headers: { 'Content-Type': 'application/json', Authorization: apiKey, ...init?.headers },
      })
    } catch (error) {
      throw new EngineError(`Postnify tidak dapat dihubungi: ${errorText(error)}`, true, PROVIDER_ID)
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      const retryable = response.status >= 500
      throw new EngineError(`Postnify menolak permintaan (${response.status}): ${detail || response.statusText}`, retryable, PROVIDER_ID)
    }
    return response.json()
  }

  return {
    async listAccounts(): Promise<EngineAccount[]> {
      const payload = await request('/public/v1/integrations')
      return parseIntegrations(payload)
    },

    async submitPost(input: EngineSubmitInput): Promise<EngineSubmitResult> {
      const payload = await request('/public/v1/posts', {
        method: 'POST',
        body: JSON.stringify({
          type: 'schedule',
          date: input.scheduledAt,
          shortLink: false,
          tags: [],
          posts: [
            {
              integration: { id: input.accountId },
              value: [
                {
                  content: input.content,
                  image: (input.mediaUrls ?? []).map((url) => ({ id: randomId(), path: url })),
                  delay: 0,
                },
              ],
              settings: {},
            },
          ],
        }),
      })
      return parseSubmitResult(payload)
    },

    async fetchPostState(postId: string): Promise<EnginePostState | null> {
      // The read endpoint requires both bounds, and rejects ISO timestamps
      // without milliseconds — a bare `...Z` gets a 400.
      const now = Date.now()
      const query = new URLSearchParams({
        startDate: new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString(),
        endDate: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString(),
      })
      const payload = await request(`/public/v1/posts?${query.toString()}`)
      const rows = parsePostRows(payload)
      const row = rows.find((candidate) => candidate.id === postId)
      return row ?? null
    },
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function randomId(): string {
  return Math.random().toString(36).slice(2, 9)
}

/**
 * Validate the recorded shapes rather than casting them.
 *
 * A `as` cast here would let a changed vendor payload flow through as
 * `undefined` deep inside the queue, where the failure is much harder to
 * trace. Failing at the seam is the cheaper option.
 */
function parseIntegrations(payload: unknown): EngineAccount[] {
  if (!Array.isArray(payload)) throw new EngineError('Respons integrasi Postnify tidak berbentuk array', false, PROVIDER_ID)
  return payload.map((row) => {
    const item = row as Record<string, unknown>
    if (typeof item?.id !== 'string') throw new EngineError('Integration Postnify tanpa id', false, PROVIDER_ID)
    return {
      id: item.id,
      platform: typeof item.identifier === 'string' ? item.identifier : '',
      name: typeof item.name === 'string' ? item.name : '',
      // `profile` is absent on some integrations; null is meaningful there
      // because it is the only field comparable to an Akun username.
      profile: typeof item.profile === 'string' ? item.profile : null,
    }
  })
}

function parseSubmitResult(payload: unknown): EngineSubmitResult {
  const rows = Array.isArray(payload) ? payload : (payload as { posts?: unknown })?.posts
  const first = (Array.isArray(rows) ? rows : [])[0] as Record<string, unknown> | undefined
  if (!first || typeof first.postId !== 'string') {
    throw new EngineError('Respons submit Postnify tidak memuat postId', false, PROVIDER_ID)
  }
  return {
    postId: first.postId,
    accountId: typeof first.integration === 'string' ? first.integration : '',
  }
}

/**
 * The one place a vendor's spelling of "published" becomes our vocabulary.
 *
 * Everything downstream compares against the closed union, which is what keeps
 * a second engine from needing four coordinated edits — and what keeps
 * `'PUBLISHED'` out of `lib/auto-schedule.ts` and `lib/publication-reconcile.ts`
 * where it had escaped to.
 *
 * The fallback is `'unknown'`, and it is the load-bearing decision here. An
 * unrecognised state is not evidence of anything: mapping it to `published`
 * would let the queue mint an Unggahan with a URL we never received, and
 * mapping it to `failed` would offer a retry for a post that may already be
 * live. Waiting invents nothing.
 *
 * Observed values are recorded in `.scratch/auto-schedule/findings-postnify-api.md`
 * (2026-09-04): 'QUEUE' before the scheduled time, 'PUBLISHED' once out. The
 * failure spellings below are taken from the vendor's own docs and have not
 * been observed on a live post from this account.
 */
function normalizeStatus(raw: string): EnginePostStatus {
  switch (raw) {
    case 'PUBLISHED':
      return 'published'
    case 'QUEUE':
      return 'queued'
    case 'FAILED':
    case 'ERROR':
      return 'failed'
    default:
      return 'unknown'
  }
}

function parsePostRows(payload: unknown): EnginePostState[] {
  const rows = Array.isArray(payload) ? payload : (payload as { posts?: unknown })?.posts
  if (!Array.isArray(rows)) throw new EngineError('Respons post Postnify tidak berbentuk array', false, PROVIDER_ID)
  return rows.map((row) => {
    const item = row as Record<string, unknown>
    if (typeof item?.id !== 'string') throw new EngineError('Post Postnify tanpa id', false, PROVIDER_ID)
    return {
      id: item.id,
      status: normalizeStatus(typeof item.state === 'string' ? item.state : ''),
      releaseId: typeof item.releaseId === 'string' ? item.releaseId : null,
      releaseUrl: typeof item.releaseURL === 'string' ? item.releaseURL : null,
      // This engine's read route carries no publish timestamp. Null is the
      // honest answer; the stage records unknown precision rather than a guess.
      publishedAt: null,
    }
  })
}

/**
 * The PostNify engine, as the registry sees it (ADR-0035).
 *
 * The platform lists are the whole reason this descriptor exists. `platforms`
 * is what the engine can address; `autoPublishablePlatforms` is what this app
 * can run unattended. They differ for TikTok on purpose: PostNify holds TikTok
 * integrations, but posting there still needs a cart and music chosen at upload
 * time, and no API call can do both (ADR-0022). Hiding that difference in one
 * hardcoded array is how a future change ends up building as though every
 * platform could be posted automatically — and failing on exactly the two that
 * hurt most to redo by hand.
 *
 * `supportsComments` stays false for a reason that belongs to THIS provider and
 * to nobody else: the comment endpoint exists in its OpenAPI spec, but on its
 * session-auth surface, where our API key is not honoured (probed 2026-09-23,
 * every header variant 401). Another engine may well answer true.
 */
export const POSTNIFY_PROVIDER: EngineProvider = {
  id: PROVIDER_ID,
  label: 'PostNify',
  platforms: ['threads', 'facebook', 'tiktok'],
  autoPublishablePlatforms: ['threads', 'facebook'],
  supportsComments: false,
  envKeys: { apiKey: 'POSTNIFY_API_KEY', apiUrl: 'POSTNIFY_API_URL' },
  createClient(credential) {
    if (!credential) return null
    return createPostnifyClient({
      apiKey: credential.secret,
      apiUrl: credential.baseUrl,
      // Injected only by tests; production uses the platform's fetch.
      fetchImpl: credential.fetchImpl,
    })
  },
}
