import 'server-only'
import { createHash } from 'node:crypto'
import { and, like, lt, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamLoginLimits } from '@/db/schema'

const WINDOW_MS = 60_000
const MAX_CREATOR_CHECKS = 60
const MAX_GLOBAL_CHECKS = 240

/** Separate namespace in the existing atomic counter store; never shares login buckets. */
export async function reserveCreatorDriveChecks(db: DbConnection, creatorId: string, count = 1, now = Date.now()): Promise<boolean> {
  if (!Number.isSafeInteger(count) || count < 1 || count > 20) throw new Error('Jumlah pemeriksaan tidak valid')
  const window = Math.floor(now / WINDOW_MS)
  const expiresAt = new Date((window + 1) * WINDOW_MS).toISOString()
  const owner = createHash('sha256').update(creatorId).digest('hex')
  return db.transaction(async tx => {
    await tx.delete(iamLoginLimits).where(and(like(iamLoginLimits.key, 'drive-check:%'), lt(iamLoginLimits.expiresAt, new Date(now).toISOString())))
    for (const [key, limit] of [[`drive-check:global:${window}`, MAX_GLOBAL_CHECKS], [`drive-check:${owner}:${window}`, MAX_CREATOR_CHECKS]] as const) {
      const [row] = await tx.insert(iamLoginLimits).values({ key, count, expiresAt }).onConflictDoUpdate({ target: iamLoginLimits.key, set: { count: sql`${iamLoginLimits.count} + ${count}` } }).returning()
      if (row.count > limit) return false
    }
    return true
  })
}

export class DriveProbeBusyError extends Error {
  constructor() { super('Pemeriksaan Drive sedang penuh. Coba lagi sebentar.'); this.name = 'DriveProbeBusyError' }
}
const runtime = globalThis as unknown as { creatorDriveProbes?: number }
/** Process-local hard concurrency cap, shared across Next runtime module evaluations. */
export async function withDriveProbeSlot<T>(probe: () => Promise<T>): Promise<T> {
  if ((runtime.creatorDriveProbes ?? 0) >= 4) throw new DriveProbeBusyError()
  runtime.creatorDriveProbes = (runtime.creatorDriveProbes ?? 0) + 1
  try { return await probe() }
  finally { runtime.creatorDriveProbes = (runtime.creatorDriveProbes ?? 1) - 1 }
}
