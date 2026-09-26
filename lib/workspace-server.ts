import type { DbConnection } from '@/db'
import { listQueueRowsWithConnection, listSourceUploads } from './api-auto-schedule'
import { ensureStages, listStages, overallLabel } from './publication-stages'
import { availabilityForRow } from './publication-dispatch'
import { platformAccountAvailability, type AutoSchedulePlatform } from './auto-schedule'
import { buildAllCandidates } from './queue-build'
import { postnifyConfigured } from './postnify'
import { listAllLibraryContents } from './workspace-library'
import { buildWorkspaceRows, type WorkspaceRow } from './workspace-rows'
import type { QueueRowRecord } from './api-auto-schedule'
import type { SourceUpload } from '@/components/auto-schedule-types'

/**
 * The Workspace's whole payload, assembled in ONE place.
 *
 * Both `GET /api/workspace` and the Content page need it, and the page needs it
 * on the server so the three panes paint complete instead of filling in after a
 * second request. Assembling it twice is how the two would drift — the page
 * would show four "No Account" rows for a Content that actually has pending
 * work, which is exactly the bug that motivated this module.
 */

/** A queue row with its stage progress and engine availability attached. */
export interface WorkspaceRowView extends QueueRowRecord {
  stages: Awaited<ReturnType<typeof listStages>>
  overall: ReturnType<typeof overallLabel>
  auto: ReturnType<typeof availabilityForRow>
}

export interface WorkspacePayload {
  contents: WorkspaceRow[]
  rows: WorkspaceRowView[]
  sourceUploads: Record<string, SourceUpload>
  /**
   * Per Content, which target platforms have an Akun sharing the TikTok
   * identity.
   *
   * Carried because "no queue row" is the shape of BOTH "waiting for work" and
   * "nobody has registered an Akun here yet", and the payload could not tell
   * them apart. The chips need it to say `No Account` honestly (2026-09-26).
   */
  platformAccounts: Record<string, Record<AutoSchedulePlatform, boolean>>
  engineConfigured: boolean
}

export async function buildWorkspacePayload(db: DbConnection): Promise<WorkspacePayload> {
  const [library, queueRows, candidates] = await Promise.all([
    listAllLibraryContents(db),
    listQueueRowsWithConnection(db),
    buildAllCandidates(db),
  ])

  // Which target platforms have an Akun, keyed by Content — the chips cannot
  // name a missing account without it, and the queue rows alone are the shape
  // of BOTH "waiting to post" and "nobody registered one".
  const platformAccounts = Object.fromEntries(
    candidates.map((candidate) => [candidate.contentId, platformAccountAvailability(candidate)]),
  )

  const contents = buildWorkspaceRows(library, queueRows, platformAccounts)

  // Stages are ensured on read, exactly as the queue page does: rows built
  // before the stage split gain them here instead of looking like brand-new
  // work. Creation is idempotent and writes nothing when they already exist.
  for (const row of queueRows) {
    await ensureStages(db, row.id, row.platform)
  }
  const stages = await listStages(db, queueRows.map((r) => r.id))
  const stagesByQueue = new Map<string, typeof stages>()
  for (const stage of stages) {
    const list = stagesByQueue.get(stage.queueId) ?? []
    list.push(stage)
    stagesByQueue.set(stage.queueId, list)
  }

  const engineConfigured = postnifyConfigured()
  const rows = queueRows.map((row) => {
    const rowStages = stagesByQueue.get(row.id) ?? []
    return {
      ...row,
      stages: rowStages,
      overall: overallLabel(rowStages),
      auto: availabilityForRow(row, engineConfigured),
    }
  })

  // The TikTok source per Content. It has no queue row — copying starts FROM it
  // — so the platform pane cannot derive it from `rows` at all; without it the
  // TikTok row would claim no date for a Content that has one.
  const sourceUploads = Object.fromEntries(
    await listSourceUploads(db, contents.map((c) => c.contentId)),
  )

  return { contents, rows, sourceUploads, platformAccounts, engineConfigured }
}
