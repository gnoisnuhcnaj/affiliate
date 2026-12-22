import type { DbConnection } from '@/db'
import { listQueueRowsWithConnection, listSourceUploads } from './api-auto-schedule'
import { ensureStagesForRows, listStages, overallLabel } from './publication-stages'
import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import { availabilityForRow } from './publication-dispatch'
import { computeOverallStatus } from './publication-status'
import {
  accountIdentityKey,
  platformAccountAvailability,
  type AutoSchedulePlatform,
  type QueueAccount,
} from './auto-schedule'
import { getAccountCrossPostPrefsMap, type AccountCrossPostPrefsMap } from './account-crosspost-prefs'
import { cartCountIsComplete } from './cart-status'
import type { AccountDeviceSlotSummary } from './device-slot-types'
import { automateToolConfigured } from './automate-tools/registry'
import { listAllLibraryContents, type WorkspaceLibraryContent } from './workspace-library'
import { buildWorkspaceRows, type WorkspaceRow } from './workspace-rows'
import type { QueueRowRecord } from './api-auto-schedule'
import { accounts, contents, products, unggahanCartProducts, unggahanProducts, unggahans } from '@/db/schema'
import { ensureLegacyBufferConnection, listBufferConnections } from './buffer-connections'
import { getAccountDeviceSlotMap, lookupDeviceSlot } from './workspaces/device-account-slots'
import type { SourceUpload } from '@/components/auto-schedule-types'

/**
 * Every LIVE Akun, in the shape the identity rules read.
 *
 * Archived rows are left out entirely (CONTEXT.md, Arsip Akun): the registry
 * keeps them for history, and offering one as a target would post through an
 * identity the team retired.
 */
interface WorkspaceRegistryAccount extends QueueAccount {
  tiktokCartStatus: string
}

async function listRegistryAccounts(db: DbConnection): Promise<WorkspaceRegistryAccount[]> {
  const rows = await db
    .select({
      id: accounts.id,
      username: accounts.username,
      groupName: accounts.groupName,
      platform: accounts.platform,
      tiktokCartStatus: accounts.tiktokCartStatus,
    })
    .from(accounts)
    .where(isNull(accounts.archivedAt))
  return rows
}

/**
 * Lightweight count of pending TikTok publications whose account has been
 * reviewed as `tiktokCartStatus === 'ready'` and whose yellow cart is still
 * incomplete — mirrors `listPendingTikTokCartItems` + `readyItems.length`
 * without scanning `tiktok_cart_jobs` or recomputing device slot maps.
 */
export async function countReadyTikTokCartItems(db: DbConnection): Promise<number> {
  const readyUploads = await db
    .select({
      unggahanId: unggahans.id,
      cartConfirmed: unggahans.cartConfirmed,
    })
    .from(unggahans)
    .innerJoin(contents, eq(contents.id, unggahans.contentId))
    .innerJoin(accounts, eq(accounts.id, unggahans.socialAccountId))
    .where(
      and(
        eq(unggahans.platform, 'tiktok'),
        isNull(accounts.archivedAt),
        eq(accounts.tiktokCartStatus, 'ready'),
        or(isNull(unggahans.cartConfirmed), eq(unggahans.cartConfirmed, false)),
      ),
    )

  if (readyUploads.length === 0) return 0
  const uploadIds = readyUploads.map((row) => row.unggahanId)

  const [marketedRows, cartedRows] = await Promise.all([
    db
      .select({ unggahanId: unggahanProducts.unggahanId })
      .from(unggahanProducts)
      .innerJoin(products, eq(products.id, unggahanProducts.productId))
      .where(inArray(unggahanProducts.unggahanId, uploadIds)),
    db
      .select({
        unggahanId: unggahanCartProducts.unggahanId,
        productId: unggahanCartProducts.productId,
      })
      .from(unggahanCartProducts)
      .where(inArray(unggahanCartProducts.unggahanId, uploadIds)),
  ])

  const marketedCountByUpload = new Map<string, number>()
  for (const row of marketedRows) {
    marketedCountByUpload.set(row.unggahanId, (marketedCountByUpload.get(row.unggahanId) ?? 0) + 1)
  }

  const cartedByUpload = new Map<string, Set<string>>()
  for (const row of cartedRows) {
    const set = cartedByUpload.get(row.unggahanId) ?? new Set<string>()
    set.add(row.productId)
    cartedByUpload.set(row.unggahanId, set)
  }

  let count = 0
  for (const row of readyUploads) {
    const productCount = marketedCountByUpload.get(row.unggahanId) ?? 0
    if (productCount === 0) continue
    const cartedSet = cartedByUpload.get(row.unggahanId) ?? new Set<string>()
    if (
      !cartCountIsComplete({
        productCount,
        cartProductIds: [...cartedSet],
        cartConfirmed: row.cartConfirmed,
      })
    ) {
      count += 1
    }
  }
  return count
}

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
  crossPostPrefs?: AccountCrossPostPrefsMap
  automateToolConfigured: boolean
}

export async function buildWorkspacePayload(
  db: DbConnection,
  {
    readOnly = false,
    library: preloadedLibrary,
  }: {
    readOnly?: boolean
    library?: WorkspaceLibraryContent[] | Promise<WorkspaceLibraryContent[]>
  } = {},
): Promise<WorkspacePayload> {
  // Materialize legacy Buffer connection at most once before parallel reads (readOnly skips writes).
  if (!readOnly) await ensureLegacyBufferConnection(db)

  const [bufferConnectionList, library, queueRows, registry, deviceSlots, crossPostPrefs] = await Promise.all([
    listBufferConnections(db, { readOnly: true }),
    preloadedLibrary ? Promise.resolve(preloadedLibrary) : listAllLibraryContents(db),
    listQueueRowsWithConnection(db),
    listRegistryAccounts(db),
    getAccountDeviceSlotMap(db),
    getAccountCrossPostPrefsMap(db),
  ])
  const bufferConnections = new Map(bufferConnectionList.map((connection) => [connection.id, connection]))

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

  // All three post-queue queries are independent (TikTok source uploads,
  // idempotent stage reads/repairs, and provider configuration lookups), so
  // execute them concurrently instead of serially.
  const uniqueProviderIds = [...new Set(queueRows.map((row) => row.providerId))]
  const [sourceUploadMap, stages, providerConfigEntries] = await Promise.all([
    listSourceUploads(db, library.map((c) => c.id)),
    readOnly ? listStages(db, queueRows.map((row) => row.id)) : ensureStagesForRows(db, queueRows),
    Promise.all(
      uniqueProviderIds.map(
        async (providerId) => [providerId, await automateToolConfigured(db, providerId)] as const,
      ),
    ),
  ])

  const sourceUploads = Object.fromEntries(sourceUploadMap)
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
  const tiktokCartStatuses: Record<string, 'unreviewed' | 'not_ready' | 'ready'> = {}
  const sortedTikTokRegistry = registry
    .filter((acc) => acc.platform === 'tiktok')
    .sort((a, b) => a.id.localeCompare(b.id))
  for (const acc of sortedTikTokRegistry) {
    const key = accountIdentityKey(acc)
    if (!key || Object.hasOwn(tiktokCartStatuses, key)) continue
    tiktokCartStatuses[key] =
      acc.tiktokCartStatus === 'ready' || acc.tiktokCartStatus === 'not_ready'
        ? acc.tiktokCartStatus
        : 'unreviewed'
  }
  const workspaceContents = buildWorkspaceRows(
    library,
    refreshedQueueRows,
    platformAccounts,
    deviceSlotsRecord,
    { crossPostPrefs, tiktokCartStatuses },
  )

  const configuredByProvider = new Map(providerConfigEntries)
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

  return {
    contents: workspaceContents,
    rows,
    sourceUploads,
    platformAccounts,
    crossPostPrefs,
    automateToolConfigured: engineIsConfigured,
  }
}
