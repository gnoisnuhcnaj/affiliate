import type { AutomateToolAccount, AutomateToolClient } from './automate-tools/types'

/**
 * Connection status of an Akun's mapping to the publishing engine (ADR-0021).
 *
 * Pure, and driven by an injected client, so it can be tested without a
 * network — including the expired-token case, which is the whole reason this
 * exists.
 */

/** One Akun's mapping, as held on the account row. */
export interface ConnectionCheckRow {
  accountId: string
  /** Engine integration id, or null when this Akun was never linked. */
  integrationId: string | null
  /**
   * Which engine issued that id (ADR-0035). An id without its owner would make
   * a second engine resolve every mapping through the same client.
   */
  providerId: string
  platform: string
  username: string
}

export type ConnectionStatus = 'unknown' | 'connected' | 'broken'

export interface ConnectionCheckResult {
  accountId: string
  status: ConnectionStatus
  /**
   * When the status was verified — null means never. Kept distinct from the
   * status itself so the UI can tell "not connected" from "not checked yet"
   * instead of showing both as the same warning.
   */
  checkedAt: string | null
}

/** The engine surface these rules need. Keeps fakes small. */
export type ConnectionClient = Pick<AutomateToolClient, 'listAccounts'>

export interface ConnectionSyncDeps {
  /**
   * A client per provider. Keyed by provider id, because an integration id only
   * means something to the machine that issued it — checking a PostNify id
   * against a second engine's list would report every row broken (ADR-0035).
   *
   * A provider with no entry here is simply not checked: its rows keep whatever
   * status they had, which is the same conservative shape as an unreachable
   * engine.
   */
  clientsByProvider: Record<string, ConnectionClient>
  /** ISO timestamp recorded on every row that was actually verified. */
  checkedAt: string
}

/**
 * Verify every mapped Akun against the engine's current integrations.
 *
 * Status is derived from WHAT THE ENGINE LISTS, never from the integration's
 * `disabled` flag: that flag only means the integration was not switched off,
 * and an expired token does not change it. An account whose token died simply
 * stops appearing in the list — so listing is the only honest check.
 *
 * Deliberately conservative on failure: if the engine cannot be reached,
 * nothing is marked broken and no time is recorded. Reporting "broken" from a
 * network error would be a guess that could make a working account look dead.
 */
export async function syncAccountConnections(
  rows: ConnectionCheckRow[],
  deps: ConnectionSyncDeps,
): Promise<ConnectionCheckResult[]> {
  // One list call per provider, and only for providers that actually have a row
  // to check — asking an engine about nothing is a wasted round trip that can
  // still fail for no reason.
  const listedByProvider = new Map<string, Set<string> | null>()
  const providerIds = [...new Set(rows.filter((r) => r.integrationId).map((r) => r.providerId))]
  for (const providerId of providerIds) {
    const client = deps.clientsByProvider[providerId]
    // Null means "could not check", and null is what keeps a row from being
    // reported broken: an engine we could not reach is not evidence that an
    // account died.
    listedByProvider.set(providerId, null)
    if (!client) continue
    try {
      const accounts: AutomateToolAccount[] = await client.listAccounts()
      listedByProvider.set(providerId, new Set(accounts.map((a) => a.id)))
    } catch {
      // Left null on purpose — see above.
    }
  }

  return rows.map((row) => {
    // No mapping: the Akun was never linked. That is "unknown", not "broken" —
    // nothing was lost, so it must not look like a failure.
    if (!row.integrationId) {
      return { accountId: row.accountId, status: 'unknown' as const, checkedAt: null }
    }
    const listed = listedByProvider.get(row.providerId)
    // Never checked (no client, or the engine was unreachable): report unknown
    // with no timestamp, because claiming a verification that never happened
    // is a lie the UI would render as a green badge.
    if (listed === undefined || listed === null) {
      return { accountId: row.accountId, status: 'unknown' as const, checkedAt: null }
    }
    return {
      accountId: row.accountId,
      status: listed.has(row.integrationId) ? ('connected' as const) : ('broken' as const),
      checkedAt: deps.checkedAt,
    }
  })
}
