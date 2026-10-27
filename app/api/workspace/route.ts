import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { hasPagePermission } from '@/lib/pages'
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
 * View-level access is sufficient to follow along; write routes gate
 * independently. Payload assembly stays read-only when the member cannot edit.
 */
export async function GET() {
  try {
    const gate = await requirePagePermission('/content', 'view')
    if (!gate.ok) return gate.response

    // Resolved on the server from the session's CURRENT role, so a demotion
    // takes effect on the next request instead of lingering in a client flag.
    const canEdit = hasPagePermission(gate.member, '/content', 'edit')

    const db = await getDbOrThrow()
    const payload = await buildWorkspacePayload(db, { readOnly: !canEdit })

    return NextResponse.json({ ...payload, canEdit })
  } catch (error) {
    console.error('GET workspace failed:', error)
    return NextResponse.json({ error: 'Failed to fetch workspace' }, { status: 500 })
  }
}
