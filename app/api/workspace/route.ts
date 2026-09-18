import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth, requireRole } from '@/lib/api-auth-middleware'
import { buildWorkspacePayload } from '@/lib/workspace-server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/workspace — the Workspace's whole payload.
 *
 * EVERY Content in the library, each with the state of every target platform,
 * plus the queue rows and the TikTok source the right pane needs.
 *
 * Separate from `GET /api/auto-schedule` on purpose. That route answers "what
 * work is queued" and narrows to the Contents that have rows; the Workspace
 * shows the whole library, so widening it would change a contract the frozen
 * /auto-schedule page still depends on (ADR-0028).
 *
 * The assembly lives in `lib/workspace-server.ts` because the Content page
 * needs the same payload on the server — see that module for why one source
 * matters here.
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
    const payload = await buildWorkspacePayload(db)

    return NextResponse.json({ ...payload, canEdit })
  } catch (error) {
    console.error('GET workspace failed:', error)
    return NextResponse.json({ error: 'Failed to fetch workspace' }, { status: 500 })
  }
}
