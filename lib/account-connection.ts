import type { PostnifyClient, PostnifyIntegration } from './postnify'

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
export type ConnectionClient = Pick<PostnifyClient, 'listIntegrations'>

export interface ConnectionSyncDeps {
  client: ConnectionClient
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
  let integrations: PostnifyIntegration[]
  try {
    integrations = await deps.client.listIntegrations()
  } catch {
    return rows.map((row) => ({ accountId: row.accountId, status: 'unknown' as const, checkedAt: null }))
  }

  const listed = new Set(integrations.map((i) => i.id))

  return rows.map((row) => {
    // No mapping: the Akun was never linked. That is "unknown", not "broken" —
    // nothing was lost, so it must not look like a failure.
    if (!row.integrationId) {
      return { accountId: row.accountId, status: 'unknown' as const, checkedAt: null }
    }
    return {
      accountId: row.accountId,
      status: listed.has(row.integrationId) ? ('connected' as const) : ('broken' as const),
      checkedAt: deps.checkedAt,
    }
  })
}
