import { and, desc, eq, inArray, ne, or, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { accounts, unggahanMetrics, unggahans } from '@/db/schema'
import type { PlatformPerformance } from './workspace-overview'

export type MetricSource = 'agent' | 'manual' | 'buffer'
type Metrics = Record<string, number>

/** Commerce keys staff may fill from the dashboard — extensible without migration. */
export const COMMERCE_KEYS = ['sales', 'klikEtalase', 'revenue'] as const

function nowIso(): string {
  return new Date().toISOString()
}

/**
 * Insert one snapshot AND refresh the denormalized latest/delta columns in a
 * single operation. Delta compares per-key against the previous latest; keys
 * new since then carry no delta entry. Returns null for an unknown unggahan.
 */
export async function recordSnapshot(
  db: DbConnection,
  unggahanId: string,
  metrics: Metrics,
  source: MetricSource,
  measuredAt?: string,
  providerMetrics?: unknown,
): Promise<{ delta: Metrics } | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${unggahanId}))`)
    const [row] = await tx.select().from(unggahans).where(eq(unggahans.id, unggahanId)).limit(1)
    if (!row || (source === 'agent' && (row.providerId === 'buffer' || row.lastSyncStatus === 'syncing'))) return null
    const prev = (row.latestMetrics ?? {}) as Metrics
    const next = source === 'manual' ? { ...prev, ...metrics } : {
      ...Object.fromEntries(COMMERCE_KEYS.flatMap((key) => typeof prev[key] === 'number' ? [[key, prev[key]]] : [])),
      ...metrics,
    }
    const delta: Metrics = {}
    for (const [key, value] of Object.entries(next)) {
      if (typeof prev[key] === 'number') delta[key] = value - prev[key]
    }
    const at = measuredAt ?? nowIso()
    await tx.insert(unggahanMetrics).values({ id: nanoid(), unggahanId, metrics: next, source, measuredAt: at, providerMetrics })
    await tx.update(unggahans).set({
      latestMetrics: next, latestDelta: delta, latestMeasuredAt: at,
      ...(source === 'buffer' ? { latestProviderMetrics: providerMetrics } : {}),
      ...(source === 'agent' && row.refreshStatus === 'queued' && row.lastSyncStatus === 'queued' ? {
        lastSyncStatus: 'success', lastSyncCompletedAt: nowIso(), lastSyncError: null, refreshStatus: 'idle',
      } : {}),
    }).where(eq(unggahans.id, unggahanId))
    return { delta }
  })
}

function numericMetrics(value: unknown): Metrics {
  if (!value || typeof value !== 'object') return {}
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] => Number.isFinite(entry[1])),
  )
}

/** Latest measurement of every measured publication of one Content. */
export async function listContentPerformance(db: DbConnection, contentId: string): Promise<PlatformPerformance[]> {
  const rows = await db
    .select({
      platform: unggahans.platform,
      latestMetrics: unggahans.latestMetrics,
      latestDelta: unggahans.latestDelta,
      measuredAt: unggahans.latestMeasuredAt,
    })
    .from(unggahans)
    .where(eq(unggahans.contentId, contentId))
  return rows
    .map((row) => ({
      platform: row.platform,
      metrics: numericMetrics(row.latestMetrics),
      delta: numericMetrics(row.latestDelta),
      measuredAt: row.measuredAt,
    }))
    .filter((row) => Object.keys(row.metrics).length > 0)
}

/** Mark unggahan as awaiting an agent measurement. */
export async function queueRefresh(db: DbConnection, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await db.update(unggahans).set({ refreshStatus: 'queued', lastSyncStatus: 'queued', lastSyncAttemptAt: nowIso(), lastSyncCompletedAt: null, lastSyncError: null }).where(and(inArray(unggahans.id, ids), or(isNull(unggahans.providerId), ne(unggahans.providerId, 'buffer')), or(isNull(unggahans.lastSyncStatus), ne(unggahans.lastSyncStatus, 'syncing')), ne(unggahans.refreshStatus, 'queued')))
}

/** Clear the queued flag after a successful report. */
export async function completeRefresh(db: DbConnection, id: string): Promise<void> {
  await db.update(unggahans).set({ refreshStatus: 'idle' }).where(eq(unggahans.id, id))
}

export interface QueuedUnggahan {
  id: string
  platform: string
  linkUpload: string
  accountName: string | null
}

/** Everything currently queued for scraping — generic, source-agnostic shape. */
export async function listQueuedRefresh(db: DbConnection): Promise<QueuedUnggahan[]> {
  return db
    .select({
      id: unggahans.id,
      platform: unggahans.platform,
      linkUpload: unggahans.linkUpload,
      accountName: accounts.username,
    })
    .from(unggahans)
    .leftJoin(accounts, eq(accounts.id, unggahans.socialAccountId))
    .where(eq(unggahans.refreshStatus, 'queued'))
    .orderBy(desc(unggahans.createdAt))
}

/**
 * Manual commerce input from the dashboard. Merges into the current latest so
 * engagement numbers survive, then records a 'manual' snapshot with both —
 * giving commerce its own history entries too.
 */
export async function updateCommerceMetrics(
  db: DbConnection,
  unggahanId: string,
  input: Partial<Record<(typeof COMMERCE_KEYS)[number], number>>,
): Promise<{ delta: Metrics } | null> {
  const row = (await db.select().from(unggahans).where(eq(unggahans.id, unggahanId)).limit(1))[0]
  if (!row) return null

  const clean: Metrics = {}
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
    clean[key] = value
  }
  if (Object.keys(clean).length === 0) return null

  return recordSnapshot(db, unggahanId, clean, 'manual')
}

/** Snapshot history of one Unggahan, newest first. */
export async function listSnapshots(db: DbConnection, unggahanId: string): Promise<
  Array<{ id: string; metrics: Metrics; source: string; measuredAt: string }>
> {
  const rows = await db
    .select()
    .from(unggahanMetrics)
    .where(eq(unggahanMetrics.unggahanId, unggahanId))
    .orderBy(desc(unggahanMetrics.measuredAt), desc(unggahanMetrics.id))
  return rows.map((r) => ({
    id: r.id,
    metrics: r.metrics as Metrics,
    source: r.source,
    measuredAt: r.measuredAt,
  }))
}
