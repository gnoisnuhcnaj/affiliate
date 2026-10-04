import type { DbConnection } from '@/db'
import {
  clearEngineCredential,
  listEngineCredentialStatuses,
  resolveEngineCredential,
  saveEngineCredential,
} from './automate-tools/credentials'
import { getProvider, providersForPlatform } from './automate-tools/registry'
import { AutomateToolError, type AutomateToolAccount } from './automate-tools/types'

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
  /** Where the live key comes from, or null when configured nowhere. */
  source: 'app' | 'env' | null
  updatedAt: string | null
}

export async function listEngines(db: DbConnection): Promise<AutomateToolView[]> {
  const statuses = await listEngineCredentialStatuses(db)
  return statuses.map((status) => {
    const provider = getProvider(status.providerId)
    return {
      id: status.providerId,
      label: status.label,
      keyInstructions: provider?.keyInstructions,
      platforms: provider?.platforms ?? [],
      source: status.source,
      updatedAt: status.updatedAt,
    }
  })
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
): Promise<EngineAccountsResult> {
  const provider = getProvider(providerId)
  if (!provider) return { kind: 'unknown_provider', providerId }

  // Answered BEFORE the client is built: no network call, and it works with the
  // engine unconfigured or down. A Shopee Akun must never cause a round trip
  // to an engine that cannot post there anyway.
  if (!providersForPlatform(platform).some((p) => p.id === providerId)) {
    return { kind: 'platform_unsupported', providerId, platform }
  }

  const credential = await resolveEngineCredential(db, providerId)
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
  await saveEngineCredential(db, providerId, apiKey.trim())
}

export async function removeEngineKey(db: DbConnection, providerId: string): Promise<void> {
  if (!getProvider(providerId)) throw new Error('Automate Tools tidak dikenal')
  await clearEngineCredential(db, providerId)
}
