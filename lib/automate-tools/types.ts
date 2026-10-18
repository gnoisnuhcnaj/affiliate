/**
 * The publishing-engine seam (ADR-0021, ADR-0022, ADR-0035).
 *
 * Two layers on purpose. `AutomateTool` describes an engine FOR THE REGISTRY —
 * which platforms it serves, whether it can automate the comment stage, which
 * env vars hold its credential. `AutomateToolClient` describes what a dispatch
 * actually CALLS. Callers that only need to know "can anything post here" never
 * touch a client; the queue rules only ever hold a client.
 *
 * Nothing in this file may name a vendor. A provider's wire format — its paths,
 * its auth header, its spelling of "published" — belongs in that provider's own
 * file, and reaching here for it is the leak this module exists to stop.
 */

/** One account the engine can post as, as the ENGINE lists it. */
export interface AutomateToolAccount {
  /** Engine-side id — the value stored on the Akun and posts are addressed to. */
  id: string
  /**
   * Platform, in OUR vocabulary (lowercase, matching `accounts.platform`).
   * PostNify spells this `identifier`; the mapping is that provider's business.
   */
  platform: string
  /** Display name on the platform. */
  name: string
  /**
   * Platform handle. The only field comparable to an Akun's username, and
   * notably NOT the same as `name` (ADR-0021).
   */
  profile: string | null
  nativeAccountId?: string
  organizationId?: string
  externalLink?: string | null
  disconnected?: boolean
  locked?: boolean
}

/** One post destined for one engine account. */
export interface AutomateToolSubmitInput {
  /** Engine-side account id — was `integrationId` in the PostNify vocabulary. */
  accountId: string
  /** Caption text — already rendered from the global template. */
  content: string
  /** ISO 8601 timestamp. Must include milliseconds — see the findings note. */
  scheduledAt: string
  /** Public URLs of media to attach. */
  mediaUrls?: string[]
  /** Bundled reply authored together with a new Threads root. */
  reply?: string
}

/** Result of submitting one post to the engine. */
export interface AutomateToolSubmitResult {
  /** Engine-side post id — the handle for later status reads. */
  postId: string
  /** Echo of the account the post was accepted for. */
  accountId: string
}

/**
 * The engine's lifecycle, NORMALISED.
 *
 * Vendors spell these differently ('QUEUE', 'PUBLISHED', 'FAILED', 'ERROR'),
 * and the raw string escaped past the seam into four call sites. The mapping
 * happens in the provider and nowhere else, which is what makes this a closed
 * set instead of a string anyone can compare against anything.
 *
 * `unknown` is the deliberate default for a state we do not recognise, and it
 * is not indecision:
 *
 *   - mapping it to `published` writes an Unggahan with a URL we do not have
 *   - mapping it to `failed` invites a retry on a post that may already be out
 *   - `unknown` leaves the row waiting, the only answer that invents nothing
 *
 * The cost is that a row can sit in `progress` longer than it should. That
 * still beats a row marked failed after it shipped.
 */
export type AutomateToolPostStatus = 'queued' | 'published' | 'failed' | 'unknown'

/**
 * State of one post on the engine, as read back later.
 *
 * `status` and the URL are tracked separately on purpose: they are filled at the
 * same moment for Threads, but no documentation promises that for every
 * platform, and the Unggahan row cannot be created without a URL.
 */
export interface AutomateToolPostState {
  /** Engine-side post id. */
  id: string
  /** Normalised lifecycle — never a vendor string. */
  status: AutomateToolPostStatus
  /** Platform-side id, null until the post is actually out. */
  releaseId: string | null
  /** Public URL of the published post, null until it is actually out. */
  releaseUrl: string | null
  /**
   * When it went out. Null when the engine exposes no publish timestamp — the
   * stage records unknown precision rather than guessing.
   */
  publishedAt: string | null
  threadTexts?: string[]
}

/**
 * Engine-reported failure.
 *
 * Carries `retryable` because the queue's whole `failed → progress` retry path
 * depends on distinguishing "try again" (network, 5xx) from "don't bother"
 * (bad key, unknown account). Collapsing them either spams retries that can
 * never succeed or abandons recoverable work.
 *
 * `providerId` rides along so a queue log says WHICH engine failed — otherwise
 * every line reads "engine failed", which is exactly the wrong thing to read
 * once a second provider exists.
 */
export class AutomateToolError extends Error {
  readonly retryable: boolean
  readonly providerId: string

  constructor(message: string, retryable: boolean, providerId = 'unknown') {
    super(message)
    this.name = 'AutomateToolError'
    this.retryable = retryable
    this.providerId = providerId
  }
}

/** Everything a dispatch needs from an engine. Injected; never constructed in a rule. */
export interface AutomateToolClient {
  /** Accounts currently connected and usable. */
  listAccounts(): Promise<AutomateToolAccount[]>
  /** Submit one post to one account; resolves with the engine's post id. */
  submitPost(input: AutomateToolSubmitInput): Promise<AutomateToolSubmitResult>
  /** Read the current state of one post, including its public URL when out. */
  fetchPostState(postId: string, expectedAccountId?: string): Promise<AutomateToolPostState | null>
}

/**
 * One step of a vendor's OAuth device flow (RFC 8628) — how a human authorises
 * a tool from inside the app instead of running its CLI.
 *
 * Deliberately NOT part of `AutomateToolClient`. A client is built FROM a
 * credential, and this flow is how that credential comes into existence at all:
 * requesting a code needs no credential, and exchanging one produces it. Putting
 * it on the client would not be merely awkward but structurally impossible.
 *
 * A separate, narrow interface for the same reason `AutomateToolStageClient`
 * is narrow — it keeps the fakes in the tests small.
 */
export interface AutomateToolDeviceGrant {
  /** Mint a code a human can approve. Involves no credential. */
  requestCode(options?: { fetchImpl?: typeof fetch }): Promise<DeviceGrantStart>
  /**
   * Trade an approved code for the credential.
   *
   * Never throws for a vendor VERDICT: "not yet" and "no" are answers the UI
   * must render differently, not exceptions. It throws only when the exchange
   * itself failed and can be retried.
   */
  exchange(input: { deviceCode: string; fetchImpl?: typeof fetch }): Promise<DeviceGrantOutcome>
}

/** What a human needs to act, plus the secret that polls for the result. */
export interface DeviceGrantStart {
  /**
   * The poll secret. It travels to the browser and nowhere else — no route ever
   * stores it (ADR-0036), so there is no server-side copy to expire or leak.
   */
  deviceCode: string
  /** Short code a human types. Safe to display, useless without approving it. */
  userCode: string
  verificationUri: string
  expiresInSeconds: number
  /** Vendor's requested minimum seconds between polls. Defaults to 5. */
  intervalSeconds: number
}

/**
 * The vendor's verdict, normalised.
 *
 * `pending` is the one that means "keep waiting"; every other non-granted
 * verdict means "this code is finished, ask for a new one". That split is the
 * whole point — treating `pending` as an error would show the operator a failure
 * while they are in the middle of doing exactly the right thing.
 */
export type DeviceGrantOutcome =
  | { kind: 'pending' }
  | { kind: 'granted'; secret: string }
  | { kind: 'expired' }
  /** Terminal. `error` is the vendor's own wording, carried so the UI can be specific. */
  | { kind: 'denied'; error: string }

/**
 * A resolved credential. `secret` is already decrypted and must never be logged.
 *
 * `fetchImpl` is a test seam, not a credential: production always builds this
 * from the database or the environment, neither of which can carry a function.
 * It lives here so a provider's `createClient` has one way to be driven without
 * a network — the alternative is every contract test reimplementing the client.
 */
export interface AutomateToolCredential {
  secret: string
  /** Provider-specific endpoint override, when it has one. */
  baseUrl?: string
  organizationId?: string
  /** Which store answered — the admin UI shows this so nobody wonders which key is live. */
  source: 'app' | 'env'
  /** Injected only by tests. Never present on a real credential. */
  fetchImpl?: typeof fetch
}

/** One machine that can publish for us (ADR-0035). */
export interface AutomateTool {
  /**
   * Stable key. Also the `app_settings` key suffix and the URL segment — never
   * localised, because it is an identifier rather than a label.
   */
  readonly id: string
  /** Human label for the picker ("PostNify"). */
  readonly label: string
  readonly authMethod?: 'device_grant' | 'api_key'
  readonly logo?: string
  /**
   * How a human obtains a key for this tool, when that is not obvious.
   *
   * The key ALWAYS comes from the tool, never from this app — it belongs to the
   * operator's account on the vendor's side, and this app cannot mint one. What
   * varies is how hard that is to do, so the vendor states it here rather than
   * the admin dialog guessing a URL.
   *
   * Deliberately prose, not a link: a guessed link is worse than no link, because
   * it 404s and the operator has no way to tell that from "the page moved".
   */
  readonly keyInstructions?: string
  /**
   * Whether a human can authorise this tool from inside the app (ADR-0036).
   *
   * OPTIONAL, and that is load-bearing rather than incidental: a provider with no
   * device flow simply omits this and keeps the paste-a-key path.
   * `tests/automate-tools-registry.test.ts` hand-writes a second provider that
   * omits this field, and it must keep compiling — that test is the standing
   * proof that "provider #2 is one file", and widening this interface into a
   * requirement would quietly invalidate it.
   */
  readonly deviceGrant?: AutomateToolDeviceGrant
  /**
   * Platforms this engine can ADDRESS at all. Drives the picker filter and the
   * link route's guard — one list, two readers, so they cannot disagree.
   */
  readonly platforms: readonly string[]
  /**
   * The subset this app can run a FULL automated publish for.
   *
   * Narrower than `platforms` on purpose, and the gap is a domain fact rather
   * than an implementation detail: an engine may hold a TikTok integration while
   * the workflow still needs a cart and music picked at upload time (ADR-0022).
   * That is why it lives on the provider instead of in one hardcoded array.
   */
  readonly autoPublishablePlatforms: readonly string[]
  /**
   * Can it automate the self-comment stage?
   *
   * This stays a per-provider fact because the reason is vendor-specific: one
   * engine exposes a comment endpoint only on its session-auth surface, which an
   * API key is not honoured on. A different provider may well answer yes.
   */
  readonly supportsComments: boolean
  /** Which env vars hold this provider's credential. */
  readonly envKeys: { apiKey: string; apiUrl?: string }
  /**
   * Build a live client from a credential. Returns null when the credential is
   * unusable rather than throwing — "no key" is a state callers render, not an
   * exception.
   */
  createClient(credential: AutomateToolCredential | null): AutomateToolClient | null
}

/**
 * The slice of an engine the STAGE model needs.
 *
 * Narrower than `AutomateToolClient` on purpose: the stage rules never list engine
 * accounts, so a fake only has to implement two methods — which is what lets
 * the tests that exercise the publish path stay small.
 *
 * The method names are stage vocabulary (`submitMain`, `fetchState`), not engine
 * vocabulary, and they stay that way: renaming them would edit every fake in
 * the dispatch and reconcile tests for no production gain.
 */
export interface AutomateToolStageClient {
  submitMain(input: {
    accountId: string
    caption: string
    mediaKeys: string[]
    scheduledAt: string
    reply?: string
  }): Promise<{ kind: 'accepted'; postId: string }>
  fetchState(
    postId: string,
    expectedAccountId?: string,
  ): Promise<{ status: AutomateToolPostStatus; releaseUrl: string | null; publishedAt: string | null; threadTexts?: string[] } | null>
}
