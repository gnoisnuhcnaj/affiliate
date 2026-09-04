import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth } from '@/lib/api-auth-middleware'
import { listQueueRows } from '@/lib/api-auto-schedule'
import { findBacklogContents } from '@/lib/queue-build'
import { postnifyConfigured } from '@/lib/postnify'

/**
 * GET /api/auto-schedule — the Antrean Auto Schedule.
 *
 * Read-only, so it needs authentication but no particular role: a viewer
 * follows along without being able to approve.
 */
export async function GET() {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const db = await getDbOrThrow()
    const [rows, backlog] = await Promise.all([listQueueRows(db), findBacklogContents(db)])
    return NextResponse.json({
      rows,
      // Content needing a one-time TikTok link so it becomes eligible at all.
      // Shown as a prompt to act, not an error: from in here, "never uploaded"
      // and "uploaded but never reported" are indistinguishable.
      backlog,
      // The page needs to say "the engine is not set up" rather than showing
      // an empty queue as if there were nothing to do.
      engineConfigured: postnifyConfigured(),
    })
  } catch (error) {
    console.error('GET auto-schedule failed:', error)
    return NextResponse.json({ error: 'Failed to fetch auto schedule queue' }, { status: 500 })
  }
}
