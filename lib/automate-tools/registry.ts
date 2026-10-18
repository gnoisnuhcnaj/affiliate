/**
 * The engine registry (ADR-0035).
 *
 * One map, and every reader derives from it: the picker filters by platform,
 * the availability gate asks what can publish unattended, the comment gate asks
 * whether anyone can automate the comment stage. Three questions, one answer —
 * they cannot drift apart, which is the failure ADR-0022 warns about when a
 * hardcoded array starts disagreeing with reality.
 *
 * A provider adds public metadata in metadata.ts and its factory here. Inventory
 * parity is checked by `tests/automate-tools-registry.test.ts`, which also asserts that no provider
 * serves Shopee — so adding one is a visible, deliberate break rather than a
 * number that quietly changes.
 */

import type { DbConnection } from '@/db'
import { resolveEngineCredential } from './credentials'
import { POSTNIFY_PROVIDER } from './postnify'
import type { AutomateToolClient, AutomateTool } from './types'
import { BUFFER_METADATA } from './metadata'
import { createBufferClient } from './buffer'

export const PROVIDERS: Record<string, AutomateTool> = {
  [POSTNIFY_PROVIDER.id]: POSTNIFY_PROVIDER,
  buffer: {
    ...BUFFER_METADATA,
    createClient: (credential) => credential?.organizationId ? createBufferClient({
      apiKey: credential.secret, organizationId: credential.organizationId, fetchImpl: credential.fetchImpl,
    }) : null,
  },
}

/** The provider used when an Akun records no provider of its own. */
export const DEFAULT_PROVIDER_ID = POSTNIFY_PROVIDER.id

export function listProviders(): AutomateTool[] {
  return Object.values(PROVIDERS)
}

export function getProvider(id: string): AutomateTool | null {
  return PROVIDERS[id] ?? null
}

/**
 * The engine an Akun is linked to.
 *
 * An Akun with no recorded provider falls back to the default rather than
 * resolving to nothing: every row linked before the column existed means
 * PostNify, and treating those as "no engine" would silently unpublish work
 * that is currently in flight.
 */
export function providerForAccount(row: { automateTool?: string | null }): AutomateTool {
  return getProvider(row.automateTool ?? DEFAULT_PROVIDER_ID) ?? POSTNIFY_PROVIDER
}

/** Providers that can address `platform` at all. Empty means nothing can. */
export function providersForPlatform(platform: string): AutomateTool[] {
  return listProviders().filter((p) => p.platforms.includes(platform))
}

/**
 * Platforms any provider can publish to unattended.
 *
 * This replaces the hardcoded `API_SERVABLE_PLATFORMS`. It is narrower than
 * the union of every provider's `platforms`: an engine may hold a TikTok
 * integration while posting there still needs a cart and music chosen at
 * upload time (ADR-0022).
 */
export { autoPublishablePlatforms } from './metadata'

/** Whether any provider can automate the comment stage. */
export { someProviderSupportsComment } from './metadata'

/**
 * Build a live client for one provider from wherever its key currently lives.
 *
 * This is the single call sites use instead of reaching into the environment:
 * the key may now come from the database (an admin replaced it from the app) or
 * from the environment (nobody has opened the dialog yet), and a call site that
 * still reads `process.env` directly would silently keep using a stale value
 * after the admin thought they had fixed it.
 *
 * Returns null rather than throwing when the engine is not configured — that is
 * a state the UI renders, not an exception.
 */
export async function getAutomateToolClient(
  db: DbConnection,
  providerId: string = DEFAULT_PROVIDER_ID,
): Promise<AutomateToolClient | null> {
  const provider = getProvider(providerId)
  if (!provider) return null
  if (providerId === 'buffer') {
    const { LEGACY_BUFFER_CONNECTION_ID, resolveBufferConnection } = await import('../buffer-connections')
    return provider.createClient(await resolveBufferConnection(db, LEGACY_BUFFER_CONNECTION_ID))
  }
  return provider.createClient(await resolveEngineCredential(db, providerId))
}

/** Whether a provider has a usable credential anywhere. Cheap: no client built. */
export async function automateToolConfigured(
  db: DbConnection,
  providerId: string = DEFAULT_PROVIDER_ID,
): Promise<boolean> {
  return (await resolveEngineCredential(db, providerId)) !== null
}
