/**
 * Postnify client — the single seam for Auto Schedule (ADR-0021).
 *
 * Everything the queue needs from the publishing engine goes through this
 * interface, and the interface is INJECTED into the queue rules (see
 * lib/auto-schedule.ts). That is what lets the whole flow be tested with a
 * fake client — no HTTP, no DOM, no database — and it is what makes swapping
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

/** A connected account on the publishing engine, as listed by the engine. */
export interface PostnifyIntegration {
  /** Engine-side id — the value posts are addressed to. */
  id: string
  /** Platform identifier, e.g. 'threads'. */
  identifier: string
  /** Display name on the platform. */
  name: string
  /**
   * Platform handle. This is the only field comparable to an Akun's username,
   * and notably it is NOT the same as `name` — see ADR-0021.
   */
  profile: string | null
}

/** Result of submitting one post to the engine. */
export interface PostnifySubmitResult {
  /** Engine-side post id — the handle for later status reads. */
  postId: string
  /** Echo of the integration the post was accepted for. */
  integrationId: string
}

/**
 * State of one post on the engine, as read back later.
 *
 * `state` and `releaseURL` are tracked separately on purpose: they are filled
 * at the same moment for Threads, but the documentation does not promise that
 * for every platform, and the Unggahan row cannot be created without a URL.
 */
export interface PostnifyPostState {
  /** Engine-side post id. */
  id: string
  /** Observed values: 'QUEUE' before the scheduled time, 'PUBLISHED' after. */
  state: string
  /** Platform-side id, null until the post is actually out. */
  releaseId: string | null
  /** Public URL of the published post, null until it is actually out. */
  releaseURL: string | null
}

export interface PostnifyClient {
  /** Integrations currently connected and usable. */
  listIntegrations(): Promise<PostnifyIntegration[]>
  /** Submit one post to one integration; resolves with the engine's post id. */
  submitPost(input: PostnifySubmitInput): Promise<PostnifySubmitResult>
  /** Read the current state of one post, including its public URL when out. */
  fetchPostState(postId: string): Promise<PostnifyPostState | null>
}

/** One post destined for one integration. */
export interface PostnifySubmitInput {
  integrationId: string
  /** Caption text — already rendered from the global template. */
  content: string
  /** ISO 8601 timestamp. Must include milliseconds (see findings). */
  scheduledAt: string
  /** Public URLs of media to attach. */
  mediaUrls?: string[]
}

/**
 * Engine-reported failure.
 *
 * Carries `retryable` because the queue's whole `failed → progress` retry path
 * depends on distinguishing "try again" (network, 5xx) from "don't bother"
 * (bad key, unknown integration). Collapsing them would either spam retries
 * that can never succeed or abandon recoverable work.
 */
export class PostnifyError extends Error {
  readonly retryable: boolean
  constructor(message: string, retryable: boolean) {
    super(message)
    this.name = 'PostnifyError'
    this.retryable = retryable
  }
}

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
export function getPostnifyClient(): PostnifyClient | null {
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
 * to the `PostnifyClient` interface, which is what makes the engine swappable.
 */
export function createPostnifyClient(config: PostnifyClientConfig): PostnifyClient {
  const apiKey = config.apiKey?.trim()
  if (!apiKey) {
    throw new PostnifyError('POSTNIFY_API_KEY belum dikonfigurasi di server', false)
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
      throw new PostnifyError(`Postnify tidak dapat dihubungi: ${errorText(error)}`, true)
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      const retryable = response.status >= 500
      throw new PostnifyError(`Postnify menolak permintaan (${response.status}): ${detail || response.statusText}`, retryable)
    }
    return response.json()
  }

  return {
    async listIntegrations(): Promise<PostnifyIntegration[]> {
      const payload = await request('/public/v1/integrations')
      return parseIntegrations(payload)
    },

    async submitPost(input: PostnifySubmitInput): Promise<PostnifySubmitResult> {
      const payload = await request('/public/v1/posts', {
        method: 'POST',
        body: JSON.stringify({
          type: 'schedule',
          date: input.scheduledAt,
          shortLink: false,
          tags: [],
          posts: [
            {
              integration: { id: input.integrationId },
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

    async fetchPostState(postId: string): Promise<PostnifyPostState | null> {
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
function parseIntegrations(payload: unknown): PostnifyIntegration[] {
  if (!Array.isArray(payload)) throw new PostnifyError('Respons integrasi Postnify tidak berbentuk array', false)
  return payload.map((row) => {
    const item = row as Record<string, unknown>
    if (typeof item?.id !== 'string') throw new PostnifyError('Integration Postnify tanpa id', false)
    return {
      id: item.id,
      identifier: typeof item.identifier === 'string' ? item.identifier : '',
      name: typeof item.name === 'string' ? item.name : '',
      // `profile` is absent on some integrations; null is meaningful there
      // because it is the only field comparable to an Akun username.
      profile: typeof item.profile === 'string' ? item.profile : null,
    }
  })
}

function parseSubmitResult(payload: unknown): PostnifySubmitResult {
  const rows = Array.isArray(payload) ? payload : (payload as { posts?: unknown })?.posts
  const first = (Array.isArray(rows) ? rows : [])[0] as Record<string, unknown> | undefined
  if (!first || typeof first.postId !== 'string') {
    throw new PostnifyError('Respons submit Postnify tidak memuat postId', false)
  }
  return {
    postId: first.postId,
    integrationId: typeof first.integration === 'string' ? first.integration : '',
  }
}

function parsePostRows(payload: unknown): PostnifyPostState[] {
  const rows = Array.isArray(payload) ? payload : (payload as { posts?: unknown })?.posts
  if (!Array.isArray(rows)) throw new PostnifyError('Respons post Postnify tidak berbentuk array', false)
  return rows.map((row) => {
    const item = row as Record<string, unknown>
    if (typeof item?.id !== 'string') throw new PostnifyError('Post Postnify tanpa id', false)
    return {
      id: item.id,
      state: typeof item.state === 'string' ? item.state : '',
      releaseId: typeof item.releaseId === 'string' ? item.releaseId : null,
      releaseURL: typeof item.releaseURL === 'string' ? item.releaseURL : null,
    }
  })
}
