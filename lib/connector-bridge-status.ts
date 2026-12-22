import 'server-only'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { appSettings } from '@/db/schema'

export const CONNECTOR_BRIDGE_RUNTIME_KEY = 'connector_bridge_runtime_v1'
const SHA256_HEX_RE = /^[0-9a-f]{64}$/
const REWRITE_INTERVAL_MS = 5 * 60_000
const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function isSafeBridgeKey(key: string): boolean {
  return key.length > 0 && key.length <= 100 && !FORBIDDEN_OBJECT_KEYS.has(key)
}

const bridgeRuntimeEntrySchema = z.strictObject({
  bundleSha256: z.string().regex(SHA256_HEX_RE),
  reportedAt: z.string().min(1).max(64),
})

const bridgeRuntimeMapSchema = z.record(z.string().max(100), bridgeRuntimeEntrySchema)

export type ConnectorBridgeRuntimeEntry = z.infer<typeof bridgeRuntimeEntrySchema>
export type ConnectorBridgeRuntimeMap = Record<string, ConnectorBridgeRuntimeEntry>

function sanitizeBridgeRuntimeMap(raw: ConnectorBridgeRuntimeMap): ConnectorBridgeRuntimeMap {
  const out: ConnectorBridgeRuntimeMap = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!isSafeBridgeKey(key)) continue
    out[key] = value
  }
  return out
}

/** Reads the last reported Connector bundle SHA-256 per bridge from `app_settings`. */
export async function getConnectorBridgeRuntimeMap(
  db: DbConnection,
): Promise<ConnectorBridgeRuntimeMap> {
  const rows = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, CONNECTOR_BRIDGE_RUNTIME_KEY))
    .limit(1)
  const raw = rows[0]?.value
  if (!raw) return {}
  try {
    const parsed = bridgeRuntimeMapSchema.safeParse(JSON.parse(raw))
    return parsed.success ? sanitizeBridgeRuntimeMap(parsed.data) : {}
  } catch {
    return {}
  }
}

/**
 * Records a bridge's running Connector bundle hash. Throttles redundant writes
 * when the same SHA was already persisted within the last 5 minutes.
 */
export async function recordConnectorBridgeRuntime(
  db: DbConnection,
  bridgeId: string,
  bundleSha256: string,
  now = Date.now(),
): Promise<void> {
  const normalizedSha = bundleSha256.trim().toLowerCase()
  const normalizedBridgeId = bridgeId.trim()
  if (!SHA256_HEX_RE.test(normalizedSha) || !isSafeBridgeKey(normalizedBridgeId)) return

  await db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`app-settings:${CONNECTOR_BRIDGE_RUNTIME_KEY}`}))`,
    )

    const current = await getConnectorBridgeRuntimeMap(tx)
    const existing = Object.hasOwn(current, normalizedBridgeId)
      ? current[normalizedBridgeId]
      : undefined
    if (existing && existing.bundleSha256 === normalizedSha) {
      const prevMs = Date.parse(existing.reportedAt)
      if (Number.isFinite(prevMs) && now - prevMs < REWRITE_INTERVAL_MS) {
        return
      }
    }

    const nowIso = new Date(now).toISOString()
    const next: ConnectorBridgeRuntimeMap = {
      ...current,
      [normalizedBridgeId]: {
        bundleSha256: normalizedSha,
        reportedAt: nowIso,
      },
    }
    const serialized = JSON.stringify(next)
    await tx
      .insert(appSettings)
      .values({
        key: CONNECTOR_BRIDGE_RUNTIME_KEY,
        value: serialized,
        updatedAt: nowIso,
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: {
          value: serialized,
          updatedAt: nowIso,
        },
      })
  })
}
