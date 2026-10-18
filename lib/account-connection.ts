import { normalizeUsername } from './auto-schedule'
import type { AutomateToolAccount, AutomateToolClient } from './automate-tools/types'

/**
 * Does this engine account really stand for this Akun? (ADR-0037)
 *
 * The same comparison `syncAccountConnections` makes, split out so the link route
 * can ask it BEFORE writing a mapping. Both readers use one function on purpose:
 * two copies of "what counts as the same account" would drift, and the drift
 * would show up as a mapping accepted here that the next sync immediately
 * contradicts.
 */
export function matchesAkun(
  integration: Pick<AutomateToolAccount, 'platform' | 'profile'>,
  akun: { platform: string; username: string },
): boolean {
  const wanted = normalizeUsername(akun.username)
  if (!wanted || !integration.profile) return false
  return integration.platform === akun.platform && normalizeUsername(integration.profile) === wanted
}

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
  nativeAccountId?: string | null
  identityConfirmed?: boolean
}

/**
 * 'mismatch' joins the union in ADR-0037 and is NOT a synonym for 'broken'.
 *
 * 'broken' means the mapping is gone from the engine and the fix is to
 * reconnect: the token expired. 'mismatch' means the integration is RIGHT THERE
 * and healthy, and points at a different account than the Akun claims — the fix
 * is to pick a different account or correct the username, and reconnecting
 * never helps. Collapsing the two sends the operator to the wrong fix, and the
 * loop is expensive: they reconnect, re-pick the same wrong account from the
 * same list, and land back on 'broken'.
 *
 * Same reasoning as 'unconfigured' ≠ 'engine_error' (ADR-0035) and 'unknown'
 * ≠ 'broken': states whose fixes differ must not be merged.
 */
export type ConnectionStatus = 'unknown' | 'connected' | 'broken' | 'mismatch'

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
 * Being listed is necessary but not sufficient (ADR-0037). An integration that
 * is present but belongs to a DIFFERENT account — the wrong handle, or the
 * wrong platform — would otherwise pass as a working connection and post as an
 * identity nobody chose. So a listing only becomes 'connected' when the platform
 * and the handle both agree with the Akun.
 *
 * Deliberately conservative on failure: if the engine cannot be reached,
 * nothing is marked broken and no time is recorded. Reporting "broken" from a
 * network error would be a guess that could make a working account look dead.
 * That principle extends past 'broken': anything the engine did not let us
 * confirm is 'unknown', never a failure.
 */
export async function syncAccountConnections(
  rows: ConnectionCheckRow[],
  deps: ConnectionSyncDeps,
): Promise<ConnectionCheckResult[]> {
  // One list call per provider, and only for providers that actually have a row
  // to check — asking an engine about nothing is a wasted round trip that can
  // still fail for no reason.
  // The whole ACCOUNT, not just its id: a Set of ids could answer "is this
  // mapping still listed?" but not "is it listed as THIS account?" — and that
  // second question is what makes a mapping trustworthy (ADR-0037).
  const listedByProvider = new Map<string, Map<string, AutomateToolAccount> | null>()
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
      listedByProvider.set(providerId, new Map(accounts.map((a) => [a.id, a])))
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
    // is a lie the UI would render as a green badge. This runs BEFORE the
    // identity checks below — an engine we could not reach told us nothing at
    // all about this row, so there is nothing here to second-guess.
    if (listed === undefined || listed === null) {
      return { accountId: row.accountId, status: 'unknown' as const, checkedAt: null }
    }
    const integration = listed.get(row.integrationId)
    // Gone from the engine's list: an expired token, or the integration was
    // deleted there. The mapping cannot be used, and reconnecting is the fix.
    if (!integration) {
      return { accountId: row.accountId, status: 'broken' as const, checkedAt: deps.checkedAt }
    }

    if (integration.disconnected || integration.locked) return { accountId: row.accountId, status: 'broken' as const, checkedAt: deps.checkedAt }
    if (row.providerId === 'buffer' && row.platform === 'facebook') {
      if (!row.identityConfirmed || !row.nativeAccountId || !integration.nativeAccountId) return { accountId: row.accountId, status: 'unknown' as const, checkedAt: null }
      return { accountId: row.accountId, status: integration.platform === row.platform && integration.nativeAccountId === row.nativeAccountId ? 'connected' as const : 'mismatch' as const, checkedAt: deps.checkedAt }
    }
    // Listed, but is it listed as THIS account? Where the engine did not give us
    // enough to tell (no handle on the integration, or no username on the Akun),
    // the answer is 'unknown' rather than a failure — see the header. Calling
    // that 'mismatch' would invent a fault we cannot support, and could block a
    // mapping that is perfectly fine.
    const wantedHandle = normalizeUsername(row.username)
    if (!wantedHandle || !integration.profile) {
      return { accountId: row.accountId, status: 'unknown' as const, checkedAt: null }
    }
    return {
      accountId: row.accountId,
      status: matchesAkun(integration, row) ? ('connected' as const) : ('mismatch' as const),
      checkedAt: deps.checkedAt,
    }
  })
}
