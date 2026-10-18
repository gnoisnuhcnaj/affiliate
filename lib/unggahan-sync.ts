import 'server-only'
import { and, eq, isNull, lt, ne, or, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { unggahans } from '@/db/schema'
import { queueRefresh, recordSnapshot } from './api-unggahan-metrics'
import { ensureLegacyBufferConnection, resolveBufferConnection } from './buffer-connections'
import { readBufferMetrics } from './automate-tools/buffer'
import type { BufferMetric } from './buffer-read-types'

export type SyncOutcome = { status: 'success' | 'fail' | 'queued' | 'in_progress' | 'not_found'; error?: string }
type Publication = typeof unggahans.$inferSelect
type Measurement = { availability: string; metrics: BufferMetric[]; metricsUpdatedAt: string | null }

async function readMetrics(db: DbConnection, row: Publication): Promise<Measurement> {
  const credential = await resolveBufferConnection(db, row.bufferConnectionId, true)
  if (!credential || credential.organizationId !== row.providerOrganizationId) throw new Error('scope')
  return readBufferMetrics({ apiKey: credential.secret, organizationId: row.providerOrganizationId!, channelId: row.providerAccountId! }, row.providerPostId!)
}

/** Provider reads never publish, discover, or rebind a publication. */
export async function syncUnggahan(db: DbConnection, id: string, deps: { read?: (row: Publication) => Promise<Measurement> } = {}): Promise<SyncOutcome> {
  await ensureLegacyBufferConnection(db)
  const [row] = await db.select().from(unggahans).where(eq(unggahans.id, id)).limit(1)
  if (!row) return { status: 'not_found' }
  if (row.providerId !== 'buffer') {
    await queueRefresh(db, [id])
    return { status: row.lastSyncStatus === 'syncing' ? 'in_progress' : 'queued' }
  }
  const at = new Date().toISOString()
  const token = nanoid()
  const cutoff = new Date(Date.now() - 120_000).toISOString()
  const claimed = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`)
    return tx.update(unggahans).set({ lastSyncStatus: 'syncing', lastSyncAttemptAt: at, lastSyncCompletedAt: null, lastSyncError: null, syncToken: token, refreshStatus: 'idle' }).where(and(eq(unggahans.id, id), or(isNull(unggahans.lastSyncStatus), ne(unggahans.lastSyncStatus, 'syncing'), lt(unggahans.lastSyncAttemptAt, cutoff)))).returning()
  })
  if (!claimed.length) return { status: 'in_progress' }
  let reason = 'Metrik Buffer tidak dapat dibaca — periksa koneksi dan izin'
  try {
    if (!row.providerPostId || !row.providerAccountId || !row.providerOrganizationId) {
      reason = 'Identitas postingan Buffer belum lengkap'
      throw new Error('identity')
    }
    const result = await (deps.read ? deps.read(row) : readMetrics(db, row))
    if (result.availability !== 'available' || !result.metrics.length) {
      reason = 'Insight belum tersedia dari Buffer'
      throw new Error('unavailable')
    }
    const metrics: Record<string, number> = {}
    for (const metric of result.metrics) {
      if (!Number.isFinite(metric.value) || metric.value < 0 || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(metric.type)) continue
      if (metric.unit !== 'count') continue
      if (['sales', 'klikEtalase', 'revenue'].includes(metric.type)) continue
      // Preserve provider types: reactions are not silently renamed to likes.
      metrics[metric.type] = metric.value
    }
    if (!Object.keys(metrics).length) {
      reason = 'Format metrik Buffer belum didukung'
      throw new Error('metrics')
    }
    const stored = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`)
      const [current] = await tx.select().from(unggahans).where(eq(unggahans.id, id)).limit(1)
      if (!current || current.syncToken !== token || current.lastSyncStatus !== 'syncing') return false
      if (current.bufferConnectionId !== row.bufferConnectionId || current.providerId !== row.providerId || current.providerPostId !== row.providerPostId || current.providerAccountId !== row.providerAccountId || current.providerOrganizationId !== row.providerOrganizationId) return false
      const connection = tx as DbConnection
      await recordSnapshot(connection, id, metrics, 'buffer', result.metricsUpdatedAt ?? undefined, { metrics: result.metrics, metricsUpdatedAt: result.metricsUpdatedAt, fetchedAt: at })
      await tx.update(unggahans).set({ lastSyncStatus: 'success', lastSyncCompletedAt: new Date().toISOString(), lastSyncError: null, syncToken: null }).where(and(eq(unggahans.id, id), eq(unggahans.syncToken, token)))
      return true
    })
    if (stored) return { status: 'success' }
    reason = 'Percobaan sync sudah berubah — muat ulang'
  } catch {
    // Provider error details may contain private input; only persist a safe reason.
  }
  const failed = await db.update(unggahans).set({ lastSyncStatus: 'fail', lastSyncCompletedAt: new Date().toISOString(), lastSyncError: reason, syncToken: null }).where(and(eq(unggahans.id, id), eq(unggahans.syncToken, token))).returning()
  return failed.length ? { status: 'fail', error: reason } : { status: 'in_progress' }
}
