import { desc, eq, inArray } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { socialAccounts, unggahanMetrics, unggahans } from '@/db/schema'

export type MetricSource = 'agent' | 'manual'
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
): Promise<{ delta: Metrics } | null> {
  const row = (await db.select().from(unggahans).where(eq(unggahans.id, unggahanId)).limit(1))[0]
  if (!row) return null

  const prev = (row.latestMetrics ?? {}) as Metrics
  const delta: Metrics = {}
  for (const [key, value] of Object.entries(metrics)) {
    if (typeof prev[key] === 'number') delta[key] = value - (prev[key] as number)
  }

  await db.insert(unggahanMetrics).values({
    id: nanoid(),
    unggahanId,
    metrics,
    source,
    measuredAt: measuredAt ?? nowIso(),
  })
  await db
    .update(unggahans)
    .set({ latestMetrics: metrics, latestDelta: delta, latestMeasuredAt: measuredAt ?? nowIso() })
    .where(eq(unggahans.id, unggahanId))

  return { delta }
}

/** Mark unggahan as awaiting an agent measurement. */
export async function queueRefresh(db: DbConnection, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await db.update(unggahans).set({ refreshStatus: 'queued' }).where(inArray(unggahans.id, ids))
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
      accountName: socialAccounts.name,
    })
    .from(unggahans)
    .leftJoin(socialAccounts, eq(socialAccounts.id, unggahans.socialAccountId))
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

  const merged: Metrics = { ...((row.latestMetrics ?? {}) as Metrics), ...clean }
  return recordSnapshot(db, unggahanId, merged, 'manual')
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
