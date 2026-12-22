import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { rebuildQueue } from '@/lib/api-auto-schedule'

/**
 * POST /api/auto-schedule/refresh — rebuild the queue from current data.
 *
 * Rows that exist already are left untouched, so this is safe to call at any
 * time: a caption someone edited or a status they advanced survives a refresh.
 * The exception is a row with NOTHING recorded that names an Akun the current
 * build would not choose — it is re-pointed, or removed when no Akun matches,
 * because leaving it would credit a platform with an identity that no longer
 * posts there (see `reconcileQueueRows`).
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
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response

  try {
    const db = await getDbOrThrow()
    const result = await rebuildQueue(db)
    return NextResponse.json(result)
  } catch (error) {
    console.error('POST auto-schedule/refresh failed:', error)
    return NextResponse.json({ error: 'Failed to refresh auto schedule queue' }, { status: 500 })
  }
}
