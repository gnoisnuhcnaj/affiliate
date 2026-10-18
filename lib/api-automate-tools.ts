import type { DbConnection } from '@/db'
import { LEGACY_BUFFER_CONNECTION_ID, resolveBufferConnection } from './buffer-connections'
import { credentialsSecretConfigured } from './crypto'
import { logActivity } from './activity-log'
import {
  clearEngineCredential,
  getLastEngineActivity,
  getEngineScope,
  getStoredEngineAccountName,
  listEngineCredentialStatuses,
  resolveEngineCredential,
  saveEngineAccountName,
  saveEngineCredential,
} from './automate-tools/credentials'
import { getProvider, providersForPlatform } from './automate-tools/registry'
import {
  AutomateToolError,
  type AutomateToolAccount,
  type DeviceGrantOutcome,
  type DeviceGrantStart,
} from './automate-tools/types'

/**
 * Engine catalogue and credential plumbing (ADR-0035).
 *
 * Thin logic layer over `lib/engines/` so the routes stay shells — this repo
 * has no route-handler tests, and every `api-*.ts` function takes `db` first
 * precisely so its logic can be tested directly.
 */

/** One provider, as the picker needs it. Carries no credential material. */
export interface AutomateToolView {
  id: string
  label: string
  /** How a human obtains a key for this tool, when it is not obvious. */
  keyInstructions?: string
  platforms: readonly string[]
  /**
   * Whether the "Sambungkan" button should be offered at all (ADR-0036). The UI
   * hides it rather than letting an admin press something that is guaranteed to
   * 404 — a control that cannot work is worse than an absent one.
   */
  connectable: boolean
  authMethod?: 'device_grant' | 'api_key'
  logo?: string
  organizationId?: string
  revision?: number
  /** Where the live key comes from, or null when configured nowhere. */
  source: 'app' | 'env' | null
  updatedAt: string | null
  /**
   * The operator's own account name on this tool, typed by hand.
   *
   * Not fetchable: PostNify's `/user/self` and `/user/organizations` both answer
   * 401 to an API key (probed 2026-10-05), and the device grant returns only
   * codes and a verification URL. Null means nobody has named it yet.
   */
  accountName: string | null
  /**
   * When this tool's key last changed — from the activity log, not from the
   * credential row, which is deleted on clear. That is the point: the moment an
   * operator wants ("when did this break?") is the moment the row stops existing.
   */
  lastActivityAt: string | null
  /** What that activity was, in English. Null when unrecognised or absent. */
  lastActivityVerb: string | null
}

/**
 * What each engine event means, in English, decided on the SERVER.
 *
 * The client never maps event names to words: a new event that nobody added here
 * renders as a bare timestamp, which reads as "nothing happened" rather than as a
 * sentence about something that did. A missing entry is a visible gap, not a lie.
 *
 * `disconnected` is the important one — "cleared" means an admin pressed a button,
 * which is not the same claim as "this tool is no longer connected". They usually
 * coincide, so the wording stays on what was done rather than on what is true.
 */
const ACTIVITY_VERB: Record<string, string> = {
  engine_api_key_connected: 'connected',
  engine_api_key_updated: 'connected',
  engine_api_key_cleared: 'disconnected',
  engine_account_named: 'account named',
}

export async function listEngines(db: DbConnection): Promise<AutomateToolView[]> {
  const statuses = await listEngineCredentialStatuses(db)
  return Promise.all(
    statuses.map(async (status) => {
      const provider = getProvider(status.providerId)
      const [accountName, lastActivity, scope] = await Promise.all([
        getStoredEngineAccountName(db, status.providerId),
        getLastEngineActivity(db, status.providerId),
        status.providerId === 'buffer' ? getEngineScope(db, status.providerId) : Promise.resolve(null),
      ])
      return {
        id: status.providerId,
        label: status.label,
        keyInstructions: provider?.keyInstructions,
        platforms: provider?.platforms ?? [],
        connectable: provider?.deviceGrant !== undefined || provider?.authMethod === 'api_key',
        authMethod: provider?.authMethod,
        logo: provider?.logo,
        organizationId: scope?.organizationId,
        revision: scope?.revision ?? 0,
        source: status.source,
        updatedAt: status.updatedAt,
        // Typed by hand because PostNify exposes no endpoint for it (ADR-0036):
        // `/user/self` and `/user/organizations` both 401 to an API key, so the
        // operator types it once and it is remembered.
        accountName,
        lastActivityAt: lastActivity?.at ?? null,
        lastActivityVerb: lastActivity ? ACTIVITY_VERB[lastActivity.event] ?? null : null,
      }
    }),
  )
}

/**
 * The accounts an engine can post as, for one platform.
 *
 * A discriminated union, and the point is `engine_error`: it carries NO
 * account-shaped field at all. A dead engine therefore cannot be rendered as
 * "this engine has no accounts" — which is the reading that sends an operator
 * re-linking every account by hand after one outage.
 *
 * The three failure shapes stay distinct because they have different fixes:
 * nobody put a key in yet, the key is wrong, or the engine is down.
 */
export type EngineAccountsResult =
  | { kind: 'ok'; providerId: string; accounts: AutomateToolAccount[] }
  | { kind: 'unconfigured'; providerId: string }
  | { kind: 'unknown_provider'; providerId: string }
  | { kind: 'platform_unsupported'; providerId: string; platform: string }
  | { kind: 'engine_error'; providerId: string; message: string; retryable: boolean }

export async function listEngineAccounts(
  db: DbConnection,
  providerId: string,
  platform: string,
  connectionId?: string,
): Promise<EngineAccountsResult> {
  const provider = getProvider(providerId)
  if (!provider) return { kind: 'unknown_provider', providerId }

  // Answered BEFORE the client is built: no network call, and it works with the
  // engine unconfigured or down. A Shopee Akun must never cause a round trip
  // to an engine that cannot post there anyway.
  if (!providersForPlatform(platform).some((p) => p.id === providerId)) {
    return { kind: 'platform_unsupported', providerId, platform }
  }

  const credential = providerId === 'buffer'
    ? await resolveBufferConnection(db, connectionId ?? LEGACY_BUFFER_CONNECTION_ID)
    : await resolveEngineCredential(db, providerId)
  const client = provider.createClient(credential)
  if (!client) return { kind: 'unconfigured', providerId }

  try {
    const accounts = await client.listAccounts()
    // Filtered here rather than in the UI so a caller cannot forget to, and so
    // the list always describes the platform that was asked about.
    return {
      kind: 'ok',
      providerId,
      accounts: accounts.filter((a) => a.platform === platform),
    }
  } catch (error) {
    return {
      kind: 'engine_error',
      providerId,
      message: error instanceof Error ? error.message : 'Automate Tools tidak dapat dihubungi',
      retryable: error instanceof AutomateToolError ? error.retryable : true,
    }
  }
}

export async function setEngineKey(db: DbConnection, providerId: string, apiKey: string): Promise<void> {
  if (!getProvider(providerId)) throw new Error('Automate Tools tidak dikenal')
  if (providerId === 'buffer') throw new Error('Kunci Buffer harus divalidasi bersama organisasi melalui koneksi Buffer')
  await saveEngineCredential(db, providerId, apiKey.trim())
}

export async function removeEngineKey(db: DbConnection, providerId: string): Promise<void> {
  if (!getProvider(providerId)) throw new Error('Automate Tools tidak dikenal')
  await clearEngineCredential(db, providerId)
}

/**
 * Name the operator's account on this tool.
 *
 * Separate from `setEngineKey` because it is a label, not a credential: it is not
 * encrypted, it does not need `CREDENTIALS_SECRET`, and it survives the key being
 * cleared — the account does not change when a key does.
 */
export async function setEngineAccountName(
  db: DbConnection,
  providerId: string,
  accountName: string,
): Promise<void> {
  if (!getProvider(providerId)) throw new Error('Automate Tools tidak dikenal')
  await saveEngineAccountName(db, providerId, accountName)
}

/**
 * Authorising a tool from inside the app, without a terminal (ADR-0036).
 *
 * STATELESS by design: the `deviceCode` never touches this server. It is minted
 * here, handed to the browser, and the browser sends it back on each poll — so
 * there is no pending-grant row to expire, no sweeper to write, nothing to lose
 * on a redeploy, and no single row for two admins to overwrite mid-flow.
 *
 * That is safe rather than merely tidy. An attacker who can make this server
 * issue a code still cannot complete the exchange without reading the response,
 * and the auth server sends no CORS headers, so a cross-origin caller cannot read
 * it. And it grants no privilege beyond `PUT /api/automate-tools/[providerId]`,
 * which an admin can already call with any key — the flow only changes how the
 * key is OBTAINED, never who may store one.
 */
export type DeviceConnectStartResult =
  | { kind: 'ready'; providerId: string; start: DeviceGrantStart }
  | { kind: 'unsupported'; providerId: string }
  | { kind: 'unknown_provider'; providerId: string }
  | { kind: 'credentials_unavailable'; providerId: string }
  | { kind: 'engine_error'; providerId: string; message: string; retryable: boolean }

export async function startDeviceConnect(
  db: DbConnection,
  providerId: string,
): Promise<DeviceConnectStartResult> {
  const provider = getProvider(providerId)
  if (!provider) return { kind: 'unknown_provider', providerId }
  if (!provider.deviceGrant) return { kind: 'unsupported', providerId }
  // Checked before any work: without this secret the token cannot be stored, and
  // asking a human to authorise a tool whose credential we could not keep would
  // burn their approval for nothing.
  if (!credentialsSecretConfigured()) return { kind: 'credentials_unavailable', providerId }
  try {
    const start = await provider.deviceGrant.requestCode()
    return { kind: 'ready', providerId, start }
  } catch (error) {
    return {
      kind: 'engine_error',
      providerId,
      message: error instanceof Error ? error.message : 'Gagal meminta kode otorisasi',
      retryable: error instanceof AutomateToolError ? error.retryable : true,
    }
  }
}

/**
 * One poll. Writes only on `granted`, and then only the encrypted key.
 *
 * Every other outcome leaves the stored credential untouched — including a
 * replayed `granted`, which the vendor answers with `invalid_device_code` once
 * the code is spent. That is what makes re-clicking harmless.
 */
export async function pollDeviceConnect(
  db: DbConnection,
  providerId: string,
  deviceCode: string,
  // Nullable because the dev-mode member carries no username; the activity log
  // stores whatever it is given, same as the paste-a-key path does.
  by: string | null,
  // Typed during the flow. Optional here so a client that predates the field
  // still completes — an unnamed tool is recoverable by re-authorising, whereas
  // refusing the grant because a name was missing is not recoverable at all.
  accountName?: string,
): Promise<DeviceConnectPollResult> {
  const provider = getProvider(providerId)
  if (!provider) return { kind: 'unknown_provider', providerId }
  if (!provider.deviceGrant) return { kind: 'unsupported', providerId }
  if (!credentialsSecretConfigured()) return { kind: 'credentials_unavailable', providerId }

  let outcome: DeviceGrantOutcome
  try {
    outcome = await provider.deviceGrant.exchange({ deviceCode })
  } catch (error) {
    return {
      kind: 'engine_error',
      providerId,
      message: error instanceof Error ? error.message : 'Gagal menghubungi tool',
      retryable: error instanceof AutomateToolError ? error.retryable : true,
    }
  }

  // Spelled out rather than spread-and-cast: every non-granted verdict has a
  // different shape, and a cast here would let a new outcome reach the route as
  // a malformed union member — which is the one thing the UI reads directly.
  switch (outcome.kind) {
    case 'pending':
      return { kind: 'pending', providerId }
    case 'expired':
      return { kind: 'expired', providerId }
    case 'denied':
      return { kind: 'denied', providerId, error: outcome.error }
  }

  await saveEngineCredential(db, providerId, outcome.secret)
  // The name lands WITH the key, not as a separate step the UI might skip: a
  // granted tool with no name is permanently anonymous, since PostNify cannot be
  // asked who it belongs to. Blank is treated as absent rather than stored, so an
  // empty string never renders as a nameless tool that looks filled in.
  if (accountName?.trim()) await saveEngineAccountName(db, providerId, accountName)
  // The event, never the value — the same rule the paste-a-key path follows
  // (ADR-0035), and the reason the key still belongs to the operator's own
  // PostNify account: this changed the transport, not the issuer.
  await logActivity(db, 'engine_api_key_connected', { providerId, by })
  return { kind: 'granted', providerId }
}

export type DeviceConnectPollResult =
  | { kind: 'pending'; providerId: string }
  | { kind: 'granted'; providerId: string }
  | { kind: 'expired'; providerId: string }
  | { kind: 'denied'; providerId: string; error: string }
  | { kind: 'unsupported'; providerId: string }
  | { kind: 'unknown_provider'; providerId: string }
  | { kind: 'credentials_unavailable'; providerId: string }
  | { kind: 'engine_error'; providerId: string; message: string; retryable: boolean }
