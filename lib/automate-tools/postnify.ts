/**
 * PostNify — the first engine implementation (ADR-0035).
 *
 * Everything the queue needs from a publishing engine goes through the
 * `AutomateToolClient` interface, and that interface is INJECTED into the queue rules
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
  AutomateToolError,
  type AutomateToolAccount,
  type AutomateToolClient,
  type AutomateToolDeviceGrant,
  type AutomateToolPostState,
  type AutomateToolPostStatus,
  type AutomateTool,
  type AutomateToolSubmitInput,
  type AutomateToolSubmitResult,
  type DeviceGrantOutcome,
  type DeviceGrantStart,
} from './types'

import { POSTNIFY_METADATA } from './metadata'

/** Registry key. Also the `app_settings` key suffix and the URL segment. */
const PROVIDER_ID = POSTNIFY_METADATA.id

/** Default base URL. Overridable so a self-hosted engine can be pointed at. */
export const DEFAULT_POSTNIFY_API_URL = 'https://platform.postnify.com/api'

/**
 * Default device-flow host (ADR-0036).
 *
 * Declared up here rather than beside the device grant below, because
 * `POSTNIFY_PROVIDER` builds one at module load and a `const` is not hoisted —
 * reading it from further down is a temporal dead zone error at import time, not
 * a build error, so it would only surface when something imported the registry.
 *
 * NOT in `envKeys`, deliberately: that object is read by `resolveEngineCredential`
 * and means "this is credential config", whereas this is an authorisation host.
 * Putting it there would give the credential resolver a second key that this
 * module never reads as a secret.
 */
export const DEFAULT_POSTNIFY_AUTH_URL = 'https://cli-auth.postnify.com'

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
 * to the `AutomateToolClient` interface, which is what makes the engine swappable.
 */
export function createPostnifyClient(config: PostnifyClientConfig): AutomateToolClient {
  const apiKey = config.apiKey?.trim()
  if (!apiKey) {
    throw new AutomateToolError('POSTNIFY_API_KEY belum dikonfigurasi di server', false, PROVIDER_ID)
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
      throw new AutomateToolError(`Postnify tidak dapat dihubungi: ${errorText(error)}`, true, PROVIDER_ID)
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      const retryable = response.status >= 500
      throw new AutomateToolError(`Postnify menolak permintaan (${response.status}): ${detail || response.statusText}`, retryable, PROVIDER_ID)
    }
    return response.json()
  }

  return {
    async listAccounts(): Promise<AutomateToolAccount[]> {
      const payload = await request('/public/v1/integrations')
      return parseIntegrations(payload)
    },

    async submitPost(input: AutomateToolSubmitInput): Promise<AutomateToolSubmitResult> {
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

    async fetchPostState(postId: string): Promise<AutomateToolPostState | null> {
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
function parseIntegrations(payload: unknown): AutomateToolAccount[] {
  if (!Array.isArray(payload)) throw new AutomateToolError('Respons integrasi Postnify tidak berbentuk array', false, PROVIDER_ID)
  return payload.map((row) => {
    const item = row as Record<string, unknown>
    if (typeof item?.id !== 'string') throw new AutomateToolError('Integration Postnify tanpa id', false, PROVIDER_ID)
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

function parseSubmitResult(payload: unknown): AutomateToolSubmitResult {
  const rows = Array.isArray(payload) ? payload : (payload as { posts?: unknown })?.posts
  const first = (Array.isArray(rows) ? rows : [])[0] as Record<string, unknown> | undefined
  if (!first || typeof first.postId !== 'string') {
    throw new AutomateToolError('Respons submit Postnify tidak memuat postId', false, PROVIDER_ID)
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
function normalizeStatus(raw: string): AutomateToolPostStatus {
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

function parsePostRows(payload: unknown): AutomateToolPostState[] {
  const rows = Array.isArray(payload) ? payload : (payload as { posts?: unknown })?.posts
  if (!Array.isArray(rows)) throw new AutomateToolError('Respons post Postnify tidak berbentuk array', false, PROVIDER_ID)
  return rows.map((row) => {
    const item = row as Record<string, unknown>
    if (typeof item?.id !== 'string') throw new AutomateToolError('Post Postnify tanpa id', false, PROVIDER_ID)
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
export const POSTNIFY_PROVIDER: AutomateTool = {
  ...POSTNIFY_METADATA,
  // There is NO "Settings → API Keys" page on PostNify — that was assumed from
  // generic CLI docs and is wrong. The key comes from the OAuth device flow.
  //
  // NOT rendered in the UI any more: the paste field was removed once the device
  // flow worked end to end (ADR-0036), and there is no terminal step left to
  // describe. Kept as API surface because it is still the accurate answer to
  // "where does this key come from", which tooling and a future provider may ask.
  keyInstructions:
    'PostNify tidak punya halaman "API Keys". Kuncinya didapat lewat OAuth device flow: jalankan `postnify auth:login` di komputer, buka halaman verifikasi yang ditampilkan, masukkan kodenya, lalu salin token `pos_…`.',
  // No arguments: production uses the platform's global fetch, exactly as
  // `createClient` below does.
  deviceGrant: createPostnifyDeviceGrant(),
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

/**
 * The device flow, so an admin can authorise PostNify from this app (ADR-0036).
 *
 * What it replaces is real friction, not ceremony: until now the only way in
 * was `postnify auth:login` in a terminal, then pasting the resulting token —
 * which puts a shell in the path of a task the website can just do.
 *
 * The device grant is the reason that is possible at all. It is the flow for
 * devices that cannot open a browser, so there is no `redirect_uri`, no state
 * parameter and no callback route: the app asks for a code, a human approves it
 * in a normal browser window, and the app polls for the result. The CLI's
 * version of this makes the operator copy a token by hand only because a CLI has
 * nowhere to keep the poll state — this app does not have that problem.
 *
 * One vendor detail worth keeping: the `access_token` this returns IS the API
 * key. The CLI sends it as the raw `Authorization` header, identical to
 * `POSTNIFY_API_KEY` (see `createPostnifyClient`). So this mints a key rather
 * than opening a session, and nothing here should grow logout or idle-expiry
 * semantics.
 */
export function createPostnifyDeviceGrant(
  config: { fetchImpl?: typeof fetch; authUrl?: string } = {},
): AutomateToolDeviceGrant {
  const base = (config.authUrl?.trim() || process.env.POSTNIFY_AUTH_SERVER?.trim() || DEFAULT_POSTNIFY_AUTH_URL).replace(/\/+$/, '')

  return {
    async requestCode(options = {}): Promise<DeviceGrantStart> {
      const doFetch = options.fetchImpl ?? config.fetchImpl ?? fetch
      let response: Response
      try {
        response = await doFetch(`${base}/device/code`, {
          method: 'POST',
          // No Authorization and no client_id: probed 2026-10-04, the endpoint
          // accepts the request unauthenticated. Sending nothing is also the
          // honest shape — there is no credential here to send yet.
          headers: { 'Content-Type': 'application/json' },
        })
      } catch (error) {
        throw new AutomateToolError(`Postnify tidak dapat dihubungi: ${errorText(error)}`, true, PROVIDER_ID)
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => '')
        throw new AutomateToolError(
          `Postnify menolak permintaan kode (${response.status}): ${detail || response.statusText}`,
          response.status >= 500,
          PROVIDER_ID,
        )
      }
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null
      // Validated rather than cast: a payload missing these three fields cannot
      // drive the dialog, and finding that out here beats a screen that shows an
      // empty code and waits fifteen minutes for an answer that never arrives.
      if (
        typeof payload?.device_code !== 'string' ||
        typeof payload.user_code !== 'string' ||
        typeof payload.verification_uri !== 'string'
      ) {
        throw new AutomateToolError('Respons kode perangkat Postnify tidak lengkap', false, PROVIDER_ID)
      }
      return {
        deviceCode: payload.device_code,
        userCode: payload.user_code,
        verificationUri: payload.verification_uri,
        expiresInSeconds: typeof payload.expires_in === 'number' ? payload.expires_in : 900,
        // RFC 8628 default when the vendor does not say. Polling faster than the
        // vendor asked for earns a rate limit, not a faster answer.
        intervalSeconds: typeof payload.interval === 'number' && payload.interval > 0 ? payload.interval : 5,
      }
    },

    async exchange({ deviceCode, fetchImpl }): Promise<DeviceGrantOutcome> {
      const doFetch = fetchImpl ?? config.fetchImpl ?? fetch
      let response: Response
      try {
        response = await doFetch(`${base}/device/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device_code: deviceCode }),
        })
      } catch (error) {
        throw new AutomateToolError(`Postnify tidak dapat dihubungi: ${errorText(error)}`, true, PROVIDER_ID)
      }

      // The vendor answers 400 with a machine-readable reason for every outcome
      // that is not a token, so the body is read BEFORE the status is judged.
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null
      const token = payload?.access_token

      // Probed 2026-10-04: a 200 is not sufficient on its own. The CLI guards
      // with `response.ok && data.access_token`, and that guard is the difference
      // between "keep polling" and writing an empty string into the encrypted
      // key store — which would then read as a configured-but-broken tool with
      // nothing in the activity log to explain it.
      if (response.ok) {
        if (typeof token !== 'string' || token.trim() === '') {
          throw new AutomateToolError('Respons otorisasi Postnify tidak memuat token', false, PROVIDER_ID)
        }
        return { kind: 'granted', secret: token.trim() }
      }

      const reason = typeof payload?.error === 'string' ? payload.error : ''
      switch (reason) {
        case 'authorization_pending':
          return { kind: 'pending' }
        // RFC 8628: the vendor is asking us to back off, not to give up. Treating
        // it as terminal would punish a client for polling correctly.
        case 'slow_down':
          return { kind: 'pending' }
        case 'expired_token':
          return { kind: 'expired' }
        default:
          // Terminal, including for a reason we do not recognise: the same code
          // will produce the same answer on the next poll, so waiting helps
          // nobody. `access_denied` belongs here too — it is RFC 8628, but it was
          // never observed live, so it is not treated as a known verdict.
          return {
            kind: 'denied',
            error: reason
              ? `Postnify menolak otorisasi: ${reason}`
              : `Postnify menolak permintaan (${response.status})`,
          }
      }
    },
  }
}
