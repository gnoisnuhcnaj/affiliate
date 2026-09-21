import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { upsertQueueRows, pruneOrphanQueueRows } from '@/lib/api-auto-schedule'
import { buildQueue } from '@/lib/auto-schedule'
import { buildAllCandidates } from '@/lib/queue-build'

/**
 * POST /api/auto-schedule/refresh — rebuild the queue from current data.
 *
 * Rows that exist already are left untouched, so this is safe to call at any
 * time: a caption someone edited or a status they advanced survives a refresh.
 *
 * It ALSO removes rows whose Akun has since been archived. That is the one case
 * a refresh must not leave alone: the row names an identity the registry no
 * longer offers, so it can never be advanced, and rebuilding without pruning
 * would leave it there forever — `upsertQueueRows` only ever adds.
 *
 * Deliberately NOT called implicitly on every page load. Reading a page should
 * not create rows; this is an explicit action so the queue's contents are
 * always attributable to someone doing something.
 */
export async function POST() {
  const auth = await requireRole('editor')
  if (!auth.ok) return auth.response

  try {
    const db = await getDbOrThrow()
    const candidates = await buildAllCandidates(db)
    // buildQueue copies each candidate's products onto its rows, so the
    // Unggahan created later has something to market.
    const rows = buildQueue(candidates)
    await upsertQueueRows(db, rows)
    // After the insert, so a row this build just created for a live Akun is
    // never a candidate for removal.
    const pruned = await pruneOrphanQueueRows(db)
    return NextResponse.json({ rows: rows.length, pruned })
  } catch (error) {
    console.error('POST auto-schedule/refresh failed:', error)
    return NextResponse.json({ error: 'Failed to refresh auto schedule queue' }, { status: 500 })
  }
}
