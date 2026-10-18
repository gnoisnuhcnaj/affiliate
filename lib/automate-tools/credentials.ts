import 'server-only'
import { desc, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { activityLog, appSettings } from '@/db/schema'
import { credentialsSecretConfigured, decryptSecret, encryptSecret } from '@/lib/crypto'
import { getProvider, listProviders } from './registry'
import type { AutomateToolCredential } from './types'

export interface EngineScope { organizationId: string; accountId: string; name: string; revision: number }
export const engineScopeKey = (providerId: string) => `engine_scope:${providerId}`

export async function getEngineScope(db: DbConnection, providerId: string): Promise<EngineScope | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, engineScopeKey(providerId)))
  if (!row) return null
  try {
    const scope = JSON.parse(row.value) as Partial<EngineScope>
    return typeof scope.organizationId === 'string' && typeof scope.accountId === 'string' && typeof scope.name === 'string' && typeof scope.revision === 'number' ? scope as EngineScope : null
  } catch { return null }
}

/**
 * Where an engine's API key lives (ADR-0035).
 *
 * Before this, the only place a key could exist was the environment, which
 * made an expired credential a server-side chore: edit `.env`, restart, and
 * whoever could do that was not the person who noticed the problem. The key is
 * now stored in `app_settings`, encrypted with the same `lib/crypto.ts` the
 * registry passwords use, so an admin can replace it from the app.
 *
 * The environment is still read, and still wins nothing: DB first, env second.
 * A deployment that has never opened the settings dialog changes nothing, and
 * one that has gets to fix its own credential without a deploy.
 */

/** Namespaced so it can never collide with `caption_template`. */
export const ENGINE_CREDENTIAL_PREFIX = 'engine_api_key:'

export function engineCredentialKey(providerId: string): string {
  return `${ENGINE_CREDENTIAL_PREFIX}${providerId}`
}

/**
 * Where the operator's own account name on the tool is kept.
 *
 * A SEPARATE key from the credential, and deliberately not encrypted: this is a
 * label a human types ("akun agency kami"), not a secret. Putting it in the
 * credential row would mean it could not be read without `CREDENTIALS_SECRET`,
 * and it would be lost whenever the key is cleared — though the name outlives
 * any one key.
 *
 * Filled BY HAND because it cannot be fetched: PostNify's `/user/self` and
 * `/user/organizations` both answer 401 to an API key (probed 2026-10-05), and
 * the device grant returns only codes and a verification URL. The vendor simply
 * does not expose the account's name to a key.
 */
export const ENGINE_ACCOUNT_NAME_PREFIX = 'engine_account_name:'

export function engineAccountNameKey(providerId: string): string {
  return `${ENGINE_ACCOUNT_NAME_PREFIX}${providerId}`
}

export async function getStoredEngineAccountName(
  db: DbConnection,
  providerId: string,
): Promise<string | null> {
  const row = (
    await db.select().from(appSettings).where(eq(appSettings.key, engineAccountNameKey(providerId)))
  )[0]
  return row?.value ?? null
}

export async function saveEngineAccountName(
  db: DbConnection,
  providerId: string,
  name: string,
): Promise<void> {
  const trimmed = name.trim()
  // An empty name deletes the row rather than storing "": there is no state in
  // which the operator has deliberately blanked it, and a stored empty string
  // would render as a blank field that looks broken rather than unset.
  if (!trimmed) {
    await clearEngineAccountName(db, providerId)
    return
  }
  await db
    .insert(appSettings)
    .values({ key: engineAccountNameKey(providerId), value: trimmed })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: trimmed } })
}

export async function clearEngineAccountName(db: DbConnection, providerId: string): Promise<void> {
  await db.delete(appSettings).where(eq(appSettings.key, engineAccountNameKey(providerId)))
}

/**
 * When this tool's key last changed, and how.
 *
 * Read from `activity_log` rather than from the credential row's `updatedAt`,
 * because the row is DELETED when the key is cleared — so the one moment an
 * operator most wants to see ("when did this break?") is exactly the moment the
 * row stops existing. The log survives the delete.
 *
 * Bounded on purpose: the scan reads a slice of recent events and matches in
 * JS, because `detail` is JSON text and the provider lives inside it. A SQL JSON
 * query would need a Postgres-specific operator this codebase otherwise avoids.
 */
export async function getLastEngineActivity(
  db: DbConnection,
  providerId: string,
): Promise<{ event: string; at: string } | null> {
  const RECENT = 50
  const rows = await db
    .select({ event: activityLog.event, detail: activityLog.detail, createdAt: activityLog.createdAt })
    .from(activityLog)
    .orderBy(desc(activityLog.createdAt))
    .limit(RECENT)

  for (const row of rows) {
    if (!row.event.startsWith('engine_api_key')) continue
    let providerInDetail: unknown
    try {
      providerInDetail = (JSON.parse(row.detail ?? '{}') as { providerId?: unknown }).providerId
    } catch {
      continue
    }
    if (providerInDetail === providerId) {
      return { event: row.event, at: row.createdAt }
    }
  }
  return null
}

/**
 * The raw stored row, WITHOUT decrypting it.
 *
 * Separate from the resolver on purpose: the admin UI needs to know a key is
 * set and when it was last written, and it has no business decrypting one to
 * render a masked placeholder. Decryption happens only on the way to the
 * engine.
 */
export async function getStoredEngineCredential(
  db: DbConnection,
  providerId: string,
): Promise<{ value: string; updatedAt: string } | null> {
  const row = (
    await db.select().from(appSettings).where(eq(appSettings.key, engineCredentialKey(providerId)))
  )[0]
  return row ? { value: row.value, updatedAt: row.updatedAt } : null
}

/** Upsert one key. Encrypts before writing, so the row is never plaintext. */
export async function saveEngineCredential(
  db: DbConnection,
  providerId: string,
  secret: string,
): Promise<void> {
  const encrypted = encryptSecret(secret)
  await db
    .insert(appSettings)
    .values({ key: engineCredentialKey(providerId), value: encrypted })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: encrypted } })
}

export async function clearEngineCredential(db: DbConnection, providerId: string): Promise<void> {
  await db.delete(appSettings).where(eq(appSettings.key, engineCredentialKey(providerId)))
}

/**
 * The credential to use, or null when the engine is not configured anywhere.
 *
 * NEVER THROWS. A stored row that will not decrypt — `CREDENTIALS_SECRET`
 * changed, or was never set on this deployment — falls through to the
 * environment with a logged error, and returns null if there is no env value
 * either.
 *
 * That is deliberate. This resolver is called during the render of `/content`
 * (`buildWorkspacePayload`), so throwing here would 500 a page people can
 * otherwise use, over a credential problem they did not cause. "We have no
 * key" is a state the UI already knows how to show — it is the same
 * `engine_unconfigured` reason the app has always answered with.
 */
export async function resolveEngineCredential(
  db: DbConnection,
  providerId: string,
): Promise<AutomateToolCredential | null> {
  const stored = await getStoredEngineCredential(db, providerId)
  const scope = providerId === 'buffer' ? await getEngineScope(db, providerId) : null
  if (providerId === 'buffer' && !scope) return null
  if (stored) {
    if (credentialsSecretConfigured()) {
      try {
        return {
          secret: decryptSecret(stored.value),
          baseUrl: envApiUrl(providerId),
          source: 'app',
          organizationId: scope?.organizationId,
        }
      } catch (error) {
        // Wrong CREDENTIALS_SECRET, or a row written under a different one.
        // Falling through is better than failing the page; the admin UI shows
        // `source: 'env'` in this state, which is the honest picture.
        console.error(
          `Stored credential for engine "${providerId}" could not be decrypted; falling back to env:`,
          error instanceof Error ? error.message : error,
        )
      }
    }
  }

  const secret = envApiKey(providerId)
  if (!secret) return null
  return { secret, baseUrl: envApiUrl(providerId), source: 'env', organizationId: scope?.organizationId }
}

function envApiKey(providerId: string): string | null {
  const provider = getProvider(providerId)
  if (!provider) return null
  return process.env[provider.envKeys.apiKey]?.trim() || null
}

function envApiUrl(providerId: string): string | undefined {
  const provider = getProvider(providerId)
  const key = provider?.envKeys.apiUrl
  return key ? process.env[key]?.trim() || undefined : undefined
}

/** What the admin UI shows about one provider's credential. Never the secret. */
export interface EngineCredentialStatus {
  providerId: string
  label: string
  /** Where the live key comes from. Null = configured nowhere. */
  source: 'app' | 'env' | null
  /** When the app-stored key was last written. Null unless `source` is 'app'. */
  updatedAt: string | null
}

export async function listEngineCredentialStatuses(
  db: DbConnection,
): Promise<EngineCredentialStatus[]> {
  return Promise.all(
    listProviders().map(async (provider) => {
      const resolved = await resolveEngineCredential(db, provider.id)
      const stored = resolved?.source === 'app' ? await getStoredEngineCredential(db, provider.id) : null
      return {
        providerId: provider.id,
        label: provider.label,
        source: resolved?.source ?? null,
        updatedAt: stored?.updatedAt ?? null,
      }
    }),
  )
}
