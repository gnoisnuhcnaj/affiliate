import type { DbConnection } from '@/db'
import { listQueueRowsWithConnection, listSourceUploads } from './api-auto-schedule'
import { ensureStagesForRows, listStages, overallLabel } from './publication-stages'
import { isNull } from 'drizzle-orm'
import { availabilityForRow } from './publication-dispatch'
import { computeOverallStatus } from './publication-status'
import { platformAccountAvailability, type AutoSchedulePlatform, type QueueAccount } from './auto-schedule'
import type { AccountDeviceSlotSummary } from './device-slot-types'
import { automateToolConfigured } from './automate-tools/registry'
import { listAllLibraryContents } from './workspace-library'
import { buildWorkspaceRows, type WorkspaceRow } from './workspace-rows'
import type { QueueRowRecord } from './api-auto-schedule'
import { accounts } from '@/db/schema'
import { ensureLegacyBufferConnection, listBufferConnections } from './buffer-connections'
import { getAccountDeviceSlotMap, lookupDeviceSlot } from './workspaces/device-account-slots'

/**
 * Every LIVE Akun, in the shape the identity rules read.
 *
 * Archived rows are left out entirely (CONTEXT.md, Arsip Akun): the registry
 * keeps them for history, and offering one as a target would post through an
 * identity the team retired.
 */
async function listRegistryAccounts(db: DbConnection): Promise<QueueAccount[]> {
  const rows = await db
    .select({ id: accounts.id, username: accounts.username, platform: accounts.platform })
    .from(accounts)
    .where(isNull(accounts.archivedAt))
  return rows
}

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
  deviceSlot?: AccountDeviceSlotSummary | null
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
  automateToolConfigured: boolean
}

export async function buildWorkspacePayload(db: DbConnection, { readOnly = false }: { readOnly?: boolean } = {}): Promise<WorkspacePayload> {
  if (!readOnly) await ensureLegacyBufferConnection(db)
  const bufferConnections = new Map((await listBufferConnections(db, { readOnly })).map((connection) => [connection.id, connection]))
  const [library, queueRows, registry, deviceSlots] = await Promise.all([
    listAllLibraryContents(db),
    listQueueRowsWithConnection(db),
    listRegistryAccounts(db),
    getAccountDeviceSlotMap(db),
  ])

  // The TikTok source per Content. It has no queue row — copying starts FROM it
  // — so the platform pane cannot derive it from `rows` at all; without it the
  // TikTok row would claim no date for a Content that has one.
  const sourceUploads = Object.fromEntries(
    await listSourceUploads(db, library.map((c) => c.id)),
  )

  // Which target platforms have an Akun, keyed by Content — the chips cannot
  // name a missing account without it, and a missing queue row is the shape of
  // BOTH "waiting to post" and "nobody registered one".
  //
  // The identity is the Content's OWN chosen handle, not the one on its TikTok
  // publication: TikTok is a peer platform here, not the gate (2026-09-26).
  const platformAccounts = Object.fromEntries(
    library.map((content) => [
      content.id,
      platformAccountAvailability(
        registry,
        content.accountUsername ? { username: content.accountUsername } : null,
      ),
    ]),
  )

  // Stages are ensured on read, exactly as the queue page does: rows built
  // before the stage split gain them here instead of looking like brand-new
  // work. Creation is idempotent and writes nothing when they already exist.
  const stages = readOnly ? await listStages(db, queueRows.map(row => row.id)) : await ensureStagesForRows(db, queueRows)
  const stagesByQueue = new Map<string, typeof stages>()
  for (const stage of stages) {
    const list = stagesByQueue.get(stage.queueId) ?? []
    list.push(stage)
    stagesByQueue.set(stage.queueId, list)
  }

  // Legacy comment rows remain historical facts, not an outstanding Threads step.
  const refreshedQueueRows = queueRows.map((row) => row.platform === 'threads'
    ? { ...row, status: computeOverallStatus(['main'], stagesByQueue.get(row.id) ?? []) } : row)
  const deviceSlotsRecord = Object.fromEntries(deviceSlots)
  const contents = buildWorkspaceRows(library, refreshedQueueRows, platformAccounts, deviceSlotsRecord)

  // Async because the key may now live in the database (ADR-0035). Resolved
  // here, during a server render, so it must degrade rather than throw.
  const configuredByProvider = new Map(await Promise.all([...new Set(queueRows.map((row) => row.providerId))].map(async (providerId) => [providerId, await automateToolConfigured(db, providerId)] as const)))
  const engineIsConfigured = [...configuredByProvider.values()].some(Boolean) || [...bufferConnections.values()].some((connection) => !connection.archivedAt) || deviceSlots.size > 0
  const rows = refreshedQueueRows.map((row) => {
    const rowStages = stagesByQueue.get(row.id) ?? []
    const rowDeviceSlot = lookupDeviceSlot(deviceSlots, {
      id: row.accountId,
      platform: row.platform,
      username: row.accountUsername,
    })
    return {
      ...row,
      ...(rowDeviceSlot ? { deviceSlot: rowDeviceSlot } : {}),
      stages: rowStages,
      overall: overallLabel(rowStages, row.platform),
      auto: availabilityForRow(
        { ...row, deviceSlot: rowDeviceSlot },
        row.providerId === 'buffer'
          ? !!row.bufferConnectionId && !!bufferConnections.get(row.bufferConnectionId) && !bufferConnections.get(row.bufferConnectionId)?.archivedAt
          : configuredByProvider.get(row.providerId) === true,
      ),
    }
  })

  return { contents, rows, sourceUploads, platformAccounts, automateToolConfigured: engineIsConfigured }
}
