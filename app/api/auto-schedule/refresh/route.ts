import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { upsertQueueRows } from '@/lib/api-auto-schedule'
import { buildQueue } from '@/lib/auto-schedule'
import { buildAllCandidates } from '@/lib/queue-build'

/**
 * POST /api/auto-schedule/refresh — rebuild the queue from current data.
 *
 * Rows that exist already are left untouched, so this is safe to call at any
 * time: a caption someone edited or a status they advanced survives a refresh.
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
    return NextResponse.json({ rows: rows.length })
  } catch (error) {
    console.error('POST auto-schedule/refresh failed:', error)
    return NextResponse.json({ error: 'Failed to refresh auto schedule queue' }, { status: 500 })
  }
}
