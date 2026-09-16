import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth, requireRole } from '@/lib/api-auth-middleware'
import { listQueueRowsWithConnection, listSourceUploads } from '@/lib/api-auto-schedule'
import { getPublicationView } from '@/lib/publication-draft'
import { availabilityForRow } from '@/lib/publication-dispatch'
import { ensureStages, listStages, overallLabel } from '@/lib/publication-stages'
import { findBacklogContents, listContentsByIds } from '@/lib/queue-build'
import { groupQueueByContent } from '@/lib/queue-grouping'
import { postnifyConfigured } from '@/lib/postnify'

/**
 * GET /api/auto-schedule — the Antrean Auto Schedule.
 *
 * Read-only, so it needs authentication but no particular role: a viewer
 * follows along without being able to approve.
 *
 * The payload now carries the shared publication draft and each row's stage
 * progress, because the right pane shows one shared editor plus a per-platform
 * stepper. Read paths never submit anything and never lock a draft.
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
    const [rows, backlog] = await Promise.all([listQueueRowsWithConnection(db), findBacklogContents(db)])
    // Only the Contents that actually have rows — grouping every Content would
    // send the whole library down for nothing.
    const queued = await listContentsByIds(db, [...new Set(rows.map((r) => r.contentId))])

    // Stages are ensured on read so rows built before this change gain them
    // instead of looking like brand-new work. Creation is idempotent and writes
    // nothing when the stages already exist.
    for (const row of rows) {
      await ensureStages(db, row.id, row.platform)
    }
    const stages = await listStages(db, rows.map((r) => r.id))
    const stagesByQueue = new Map<string, typeof stages>()
    for (const stage of stages) {
      const list = stagesByQueue.get(stage.queueId) ?? []
      list.push(stage)
      stagesByQueue.set(stage.queueId, list)
    }

    const contents = groupQueueByContent(queued, rows)
    const engineConfigured = postnifyConfigured()

    // The shared draft is per Content, so it is fetched once per Content rather
    // than once per row — one draft serving several targets is the whole point.
    const publications: Record<string, Awaited<ReturnType<typeof getPublicationView>>> = {}
    for (const group of contents) {
      publications[group.contentId] = await getPublicationView(db, group.contentId)
    }

    const rowsWithProgress = rows.map((row) => {
      const rowStages = stagesByQueue.get(row.id) ?? []
      const availability = availabilityForRow(row, engineConfigured)
      return {
        ...row,
        stages: rowStages,
        overall: overallLabel(rowStages),
        auto: availability,
      }
    })

    // The TikTok source publication per Content. It has no queue row — copying
    // starts FROM it — so the right pane cannot derive TikTok from `rows` at
    // all; without this the fourth platform would simply never appear there.
    const sourceUploads = await listSourceUploads(db, [...new Set(rows.map((r) => r.contentId))])

    return NextResponse.json({
      // Grouped by Content, because the page shows one card per Content: a
      // Content owing two platforms is one piece of work, not two.
      contents,
      rows: rowsWithProgress,
      publications,
      // Keyed by contentId. A missing entry means the Content has no TikTok
      // Unggahan yet — the panel renders that as "not published", not as absent.
      sourceUploads: Object.fromEntries(sourceUploads),
      // Content needing a one-time TikTok link so it becomes eligible at all.
      // Shown as a prompt to act, not an error: from in here, "never uploaded"
      // and "uploaded but never reported" are indistinguishable.
      backlog,
      // The page needs to say "the engine is not set up" rather than showing
      // an empty queue as if there were nothing to do.
      engineConfigured,
      // Whether this viewer may write. Sent rather than assumed so the UI can
      // hide controls without a second round trip — the routes still gate on
      // their own, this is only for display.
      canEdit,
    })
  } catch (error) {
    console.error('GET auto-schedule failed:', error)
    return NextResponse.json({ error: 'Failed to fetch auto schedule queue' }, { status: 500 })
  }
}
