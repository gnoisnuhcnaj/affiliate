import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth, requireRole } from '@/lib/api-auth-middleware'
import { listQueueRowsWithConnection } from '@/lib/api-auto-schedule'
import { listAllLibraryContents } from '@/lib/workspace-library'
import { buildWorkspaceRows } from '@/lib/workspace-rows'
import { postnifyConfigured } from '@/lib/postnify'

export const dynamic = 'force-dynamic'

/**
 * GET /api/workspace — the Workspace's list.
 *
 * EVERY Content in the library, each with the state of every target platform.
 *
 * Separate from `GET /api/auto-schedule` on purpose. That route answers "what
 * work is queued" and narrows to the Contents that have rows; the Workspace
 * shows the whole library, so widening it would change a contract the frozen
 * /auto-schedule page still depends on (ADR-0028).
 *
 * Read-only, so it needs authentication but no particular role: a viewer
 * follows along without being able to publish. `canEdit` is sent for display
 * only — every write route gates on its own.
 */
export async function GET() {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    // Resolved on the server from the session's CURRENT role, so a demotion
    // takes effect on the next request instead of lingering in a client flag.
    const gate = await requireRole('editor')
    const canEdit = gate.ok

    const db = await getDbOrThrow()
    const [library, queueRows] = await Promise.all([
      listAllLibraryContents(db),
      listQueueRowsWithConnection(db),
    ])

    return NextResponse.json({
      // Shaped by a pure function so this response and the client list cannot
      // disagree about what a chip says.
      contents: buildWorkspaceRows(library, queueRows),
      // The page needs to say "the engine is not set up" rather than showing an
      // empty status as if there were nothing to do.
      engineConfigured: postnifyConfigured(),
      canEdit,
    })
  } catch (error) {
    console.error('GET workspace failed:', error)
    return NextResponse.json({ error: 'Failed to fetch workspace' }, { status: 500 })
  }
}
