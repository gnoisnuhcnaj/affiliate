import 'server-only'
import { and, asc, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  contentProducts,
  contents,
  devicePlatformAccountSlots,
  productAffiliateLinks,
  tiktokCartJobs,
  unggahans,
  workspaceBridges,
  workspaceDeviceAccountSlots,
  workspaceDevices,
} from '@/db/schema'
import { normalizeUsername } from './auto-schedule'
import { BUSINESS_TIMEZONE, businessDateToday } from './day-window'
import { DEVICE_ONLINE_WINDOW_MS, getBrokenDeviceSlotIssue } from './device-slot-types'
import {
  WEEKLY_PLANNER_PLATFORM_ORDER,
  normalizeWibDateKey,
  shiftWibDateKey,
  simulateWeeklyBatchPlan,
  wibDateAndHourFromIso,
  type MobileWeeklyPlannerResponse,
  type SimulatedBatchItem,
  type SkippedBatchItem,
  type WeeklyPlannerCandidate,
  type WeeklyPlannerDay,
  type WeeklyPlannerDevice,
  type WeeklyPlannerHourBlock,
  type WeeklyPlannerPlatform,
} from './mobile-weekly-planner-shared'
import { libraryItemLabel } from './photos'
import { PUBLICATION_AFFILIATE_PLATFORM } from './publication-draft'
import { scheduleAllPlatformsForContent } from './publication-schedule-all'
import type { DeviceCalendarBusyEntry } from './publication-scheduling'
import { getCaptionTemplate, renderCaption } from './settings'
import { getAccountDeviceSlotMap, lookupDeviceSlot } from './workspaces/device-account-slots'

export * from './mobile-weekly-planner-shared'

const wibFullDayFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: BUSINESS_TIMEZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'short',
})

const wibShortDayFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: BUSINESS_TIMEZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})

interface PlannerInternalSnapshot {
  response: MobileWeeklyPlannerResponse
  busyEntriesByDevice: Record<string, DeviceCalendarBusyEntry[]>
}

async function buildPlannerSnapshot(
  db: DbConnection,
  options?: { startDate?: string | null; now?: number },
): Promise<PlannerInternalSnapshot> {
  const now = options?.now ?? Date.now()
  const todayKey = businessDateToday(new Date(now))
  const startDate = normalizeWibDateKey(options?.startDate, todayKey)
  const dayKeys = Array.from({ length: 7 }, (_, i) => shiftWibDateKey(startDate, i))
  const dayKeySet = new Set(dayKeys)

  const [
    deviceRows,
    slotRows,
    platformSlotRows,
    slotMap,
    stageRows,
    cartRows,
    contentRows,
    contentProductRows,
    affiliateLinkRows,
    draftRows,
    activeAccountRows,
    uploadedRows,
    allMainStages,
    captionTemplate,
  ] = await Promise.all([
    db
      .select({
        id: workspaceDevices.id,
        name: workspaceDevices.name,
        state: workspaceDevices.state,
        lastSeenAt: workspaceDevices.lastSeenAt,
        batteryPercent: workspaceDevices.batteryPercent,
        freeStorageMb: workspaceDevices.freeStorageMb,
        screenLocked: workspaceDevices.screenLocked,
      })
      .from(workspaceDevices)
      .innerJoin(
        workspaceBridges,
        and(
          eq(workspaceBridges.id, workspaceDevices.bridgeId),
          eq(workspaceBridges.workspaceId, workspaceDevices.workspaceId),
        ),
      )
      .where(isNull(workspaceBridges.revokedAt))
      .orderBy(asc(workspaceDevices.name)),
    db
      .select({
        deviceId: workspaceDeviceAccountSlots.deviceId,
        slotNumber: workspaceDeviceAccountSlots.slotNumber,
        accountUsername: workspaceDeviceAccountSlots.identityUsername,
      })
      .from(workspaceDeviceAccountSlots)
      .orderBy(asc(workspaceDeviceAccountSlots.slotNumber)),
    db
      .select({
        deviceId: devicePlatformAccountSlots.deviceId,
        slotNumber: devicePlatformAccountSlots.slotNumber,
        platform: devicePlatformAccountSlots.platform,
        sessionStatus: devicePlatformAccountSlots.sessionStatus,
        accountUsername: accounts.username,
      })
      .from(devicePlatformAccountSlots)
      .innerJoin(accounts, eq(accounts.id, devicePlatformAccountSlots.accountId))
      .where(isNull(accounts.archivedAt))
      .orderBy(asc(devicePlatformAccountSlots.slotNumber), asc(devicePlatformAccountSlots.platform)),
    getAccountDeviceSlotMap(db),
    db
      .select({
        stageId: autoScheduleStages.id,
        stageKind: autoScheduleStages.kind,
        queueId: autoScheduleQueue.id,
        contentId: autoScheduleQueue.contentId,
        contentCode: contents.contentCode,
        platform: autoScheduleQueue.platform,
        accountId: accounts.id,
        accountUsername: accounts.username,
        deviceId: autoScheduleStages.providerAccountId,
        scheduledAt: autoScheduleStages.scheduledAt,
        status: autoScheduleStages.status,
        submissionSnapshot: autoScheduleStages.submissionSnapshot,
      })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
      .innerJoin(accounts, eq(accounts.id, autoScheduleQueue.accountId))
      .where(
        and(
          eq(autoScheduleStages.providerId, 'mobile-mcp'),
          inArray(autoScheduleStages.kind, ['main', 'comment']),
          inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown']),
          isNotNull(autoScheduleStages.scheduledAt),
        ),
      )
      .orderBy(asc(autoScheduleStages.scheduledAt)),
    db
      .select({
        jobId: tiktokCartJobs.id,
        contentId: tiktokCartJobs.contentId,
        contentCode: contents.contentCode,
        accountId: tiktokCartJobs.accountId,
        accountUsername: accounts.username,
        deviceId: tiktokCartJobs.deviceId,
        scheduledAt: tiktokCartJobs.scheduledAt,
        status: tiktokCartJobs.status,
        executionState: tiktokCartJobs.executionState,
      })
      .from(tiktokCartJobs)
      .innerJoin(contents, eq(contents.id, tiktokCartJobs.contentId))
      .innerJoin(accounts, eq(accounts.id, tiktokCartJobs.accountId))
      .where(inArray(tiktokCartJobs.status, ['scheduled', 'running', 'unknown']))
      .orderBy(asc(tiktokCartJobs.scheduledAt)),
    db
      .select({
        id: contents.id,
        contentCode: contents.contentCode,
        judul: contents.judul,
        jenis: contents.jenis,
        accountUsername: contents.accountUsername,
        uploadedAt: contents.uploadedAt,
      })
      .from(contents)
      .orderBy(desc(contents.uploadedAt))
      .limit(200),
    db
      .select({
        contentId: contentProducts.contentId,
        productId: contentProducts.productId,
        productName: contentProducts.productName,
        brand: contentProducts.brand,
        position: contentProducts.position,
      })
      .from(contentProducts)
      .orderBy(asc(contentProducts.position)),
    db
      .select({
        productId: productAffiliateLinks.productId,
        link: productAffiliateLinks.link,
      })
      .from(productAffiliateLinks)
      .where(eq(productAffiliateLinks.platform, PUBLICATION_AFFILIATE_PLATFORM)),
    db
      .select({
        contentId: autoSchedulePublications.contentId,
        caption: autoSchedulePublications.caption,
      })
      .from(autoSchedulePublications),
    db
      .select({
        id: accounts.id,
        username: accounts.username,
        platform: accounts.platform,
      })
      .from(accounts)
      .where(
        and(
          isNull(accounts.archivedAt),
          inArray(accounts.platform, [...WEEKLY_PLANNER_PLATFORM_ORDER]),
        ),
      ),
    db
      .select({
        contentId: unggahans.contentId,
        platform: unggahans.platform,
      })
      .from(unggahans),
    db
      .select({
        contentId: autoScheduleQueue.contentId,
        platform: autoScheduleQueue.platform,
        status: autoScheduleStages.status,
      })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .where(eq(autoScheduleStages.kind, 'main')),
    getCaptionTemplate(db),
  ])

  const slotsByDevice = new Map<string, { slot1: string | null; slot2: string | null }>()
  for (const row of slotRows) {
    const entry = slotsByDevice.get(row.deviceId) ?? { slot1: null, slot2: null }
    if (row.slotNumber === 1) entry.slot1 = row.accountUsername
    if (row.slotNumber === 2) entry.slot2 = row.accountUsername
    slotsByDevice.set(row.deviceId, entry)
  }
  const sessionIssuesByDevice = new Map<string, number>()
  for (const row of platformSlotRows) {
    const entry = slotsByDevice.get(row.deviceId) ?? { slot1: null, slot2: null }
    const handle = normalizeUsername(row.accountUsername)
    if (row.slotNumber === 1 && (!entry.slot1 || row.platform === 'tiktok')) entry.slot1 = handle
    if (row.slotNumber === 2 && (!entry.slot2 || row.platform === 'tiktok')) entry.slot2 = handle
    slotsByDevice.set(row.deviceId, entry)
    if (
      row.sessionStatus === 'logged_out' ||
      row.sessionStatus === 'app_missing' ||
      row.sessionStatus === 'mismatch'
    ) {
      sessionIssuesByDevice.set(row.deviceId, (sessionIssuesByDevice.get(row.deviceId) ?? 0) + 1)
    }
  }

  const devices: WeeklyPlannerDevice[] = deviceRows.map((d) => {
    const seenMs = d.lastSeenAt ? Date.parse(d.lastSeenAt) : Number.NaN
    const live = d.state === 'device' && Number.isFinite(seenMs) && now - seenMs <= DEVICE_ONLINE_WINDOW_MS
    const slots = slotsByDevice.get(d.id)
    return {
      id: d.id,
      name: d.name,
      live,
      batteryPercent: d.batteryPercent ?? null,
      freeStorageMb: d.freeStorageMb ?? null,
      screenLocked: d.screenLocked ?? null,
      slot1Username: slots?.slot1 ?? null,
      slot2Username: slots?.slot2 ?? null,
      sessionIssuesCount: sessionIssuesByDevice.get(d.id) ?? 0,
    }
  })

  const busyEntriesByDevice: Record<string, DeviceCalendarBusyEntry[]> = {}
  const blocksMap = new Map<string, WeeklyPlannerHourBlock>()

  const addBusyAndBlock = (entry: {
    id: string
    queueId: string | null
    jobKind: 'content_upload' | 'tiktok_cart' | 'mobile_comment'
    contentId: string
    contentCode: string | null
    accountId: string
    accountUsername: string
    platform: string
    deviceId: string
    slotNumber: 1 | 2 | null
    scheduledAt: string
    status: string
    isExecuting: boolean
  }) => {
    if (!entry.deviceId) return
    const list = busyEntriesByDevice[entry.deviceId] ?? []
    list.push({
      queueId: entry.queueId ?? `cart:${entry.id}`,
      contentId: entry.contentId,
      contentCode: entry.contentCode,
      accountId: entry.accountId,
      accountUsername: entry.accountUsername,
      platform: entry.platform,
      scheduledAt: entry.scheduledAt,
      status: entry.status,
      jobKind: entry.jobKind,
    })
    busyEntriesByDevice[entry.deviceId] = list

    const parts = wibDateAndHourFromIso(entry.scheduledAt)
    if (!parts || !dayKeySet.has(parts.date)) return
    const blockKey = `${entry.deviceId}:${parts.date}:${parts.hour}`
    const existing = blocksMap.get(blockKey)
    const item = {
      id: entry.id,
      queueId: entry.queueId,
      jobKind: entry.jobKind,
      contentId: entry.contentId,
      contentCode: entry.contentCode,
      platform: entry.platform,
      scheduledAt: entry.scheduledAt,
      wibMinute: `${String(parts.hour).padStart(2, '0')}:${parts.minute}`,
      status: entry.status,
      isExecuting: entry.isExecuting,
    }
    if (existing) {
      existing.items.push(item)
    } else {
      blocksMap.set(blockKey, {
        deviceId: entry.deviceId,
        date: parts.date,
        hour: parts.hour,
        accountUsername: entry.accountUsername,
        slotNumber: entry.slotNumber,
        items: [item],
      })
    }
  }

  for (const row of stageRows) {
    const handle = normalizeUsername(row.accountUsername)
    const slot = lookupDeviceSlot(slotMap, {
      id: row.accountId,
      platform: row.platform,
      username: row.accountUsername,
    })
    const deviceId = row.deviceId ?? slot?.deviceId ?? ''
    addBusyAndBlock({
      id: row.stageId,
      queueId: row.stageKind === 'comment' ? `comment:${row.queueId}` : row.queueId,
      jobKind: row.stageKind === 'comment' ? 'mobile_comment' : 'content_upload',
      contentId: row.contentId,
      contentCode: row.contentCode,
      accountId: row.accountId,
      accountUsername: handle,
      platform: row.platform,
      deviceId,
      slotNumber: row.submissionSnapshot?.deviceSlotNumber ?? slot?.slotNumber ?? null,
      scheduledAt: row.scheduledAt!,
      status: row.status,
      isExecuting: Boolean(row.submissionSnapshot?.execution),
    })
  }

  for (const row of cartRows) {
    const handle = normalizeUsername(row.accountUsername)
    const slot = lookupDeviceSlot(slotMap, {
      id: row.accountId,
      platform: 'tiktok',
      username: row.accountUsername,
    })
    addBusyAndBlock({
      id: row.jobId,
      queueId: null,
      jobKind: 'tiktok_cart',
      contentId: row.contentId,
      contentCode: row.contentCode,
      accountId: row.accountId,
      accountUsername: handle,
      platform: 'tiktok',
      deviceId: row.deviceId,
      slotNumber: slot?.slotNumber ?? null,
      scheduledAt: row.scheduledAt,
      status: row.status,
      isExecuting: Boolean(row.executionState),
    })
  }

  const blocks = [...blocksMap.values()].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date)
    if (a.hour !== b.hour) return a.hour - b.hour
    return a.deviceId.localeCompare(b.deviceId)
  })
  for (const block of blocks) {
    block.items.sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
  }

  const days: WeeklyPlannerDay[] = dayKeys.map((date) => {
    const midday = new Date(`${date}T12:00:00+07:00`)
    const dayBlocks = blocks.filter((b) => b.date === date)
    return {
      date,
      label: wibFullDayFormatter.format(midday),
      shortLabel: wibShortDayFormatter.format(midday),
      scheduledBlockCount: dayBlocks.length,
      scheduledItemCount: dayBlocks.reduce((acc, b) => acc + b.items.length, 0),
    }
  })

  // Index product metadata, affiliate links, drafts, accounts, and existing publications.
  const productsByContent = new Map<
    string,
    Array<{ productId: string | null; productName: string; brand: string }>
  >()
  for (const cp of contentProductRows) {
    const list = productsByContent.get(cp.contentId) ?? []
    list.push({ productId: cp.productId, productName: cp.productName, brand: cp.brand })
    productsByContent.set(cp.contentId, list)
  }

  const affiliateLinkByProduct = new Map<string, string>()
  for (const link of affiliateLinkRows) {
    if (link.link.trim()) affiliateLinkByProduct.set(link.productId, link.link.trim())
  }

  const draftByContent = new Map(draftRows.map((d) => [d.contentId, d.caption]))

  const platformsByIdentity = new Map<string, Set<WeeklyPlannerPlatform>>()
  for (const acc of activeAccountRows) {
    const id = normalizeUsername(acc.username)
    const set = platformsByIdentity.get(id) ?? new Set<WeeklyPlannerPlatform>()
    if ((WEEKLY_PLANNER_PLATFORM_ORDER as readonly string[]).includes(acc.platform)) {
      set.add(acc.platform as WeeklyPlannerPlatform)
    }
    platformsByIdentity.set(id, set)
  }

  const publishedByContent = new Map<string, Set<string>>()
  for (const row of uploadedRows) {
    const set = publishedByContent.get(row.contentId) ?? new Set<string>()
    set.add(row.platform)
    publishedByContent.set(row.contentId, set)
  }

  const busyPlatformsByContent = new Map<string, Set<string>>()
  for (const row of allMainStages) {
    if (
      row.status === 'submitting' ||
      row.status === 'progress' ||
      row.status === 'unknown' ||
      row.status === 'completed'
    ) {
      const set = busyPlatformsByContent.get(row.contentId) ?? new Set<string>()
      set.add(row.platform)
      busyPlatformsByContent.set(row.contentId, set)
    }
  }

  const candidates: WeeklyPlannerCandidate[] = []
  for (const item of contentRows) {
    const prods = productsByContent.get(item.id) ?? []
    const primary = prods[0]
    const label = libraryItemLabel({
      judul: item.judul,
      contentCode: item.contentCode,
      brand: primary?.brand,
      productName: primary?.productName,
    })

    const missingLinkCount = prods.filter(
      (p) => !p.productId || !affiliateLinkByProduct.has(p.productId),
    ).length

    const existingDraftCaption = draftByContent.get(item.id)
    const effectiveCaption =
      existingDraftCaption !== undefined
        ? existingDraftCaption
        : renderCaption(captionTemplate, prods.map((p) => p.productName), '')
            .replace(/:\s*$/, '')
            .trim()
    const captionReady = effectiveCaption.trim().length > 0

    const identity = item.accountUsername?.trim() ? normalizeUsername(item.accountUsername) : null
    const slot = identity ? (slotMap.get(identity) ?? null) : null
    const availablePlatforms = identity ? (platformsByIdentity.get(identity) ?? new Set<WeeklyPlannerPlatform>()) : new Set<WeeklyPlannerPlatform>()
    const publishedSet = publishedByContent.get(item.id) ?? new Set<string>()
    const busySet = busyPlatformsByContent.get(item.id) ?? new Set<string>()

    const rawPendingPlatforms = WEEKLY_PLANNER_PLATFORM_ORDER.filter(
      (p) => availablePlatforms.has(p) && !publishedSet.has(p) && !busySet.has(p),
    )

    // Skip items that already finished or scheduled all available platforms on their bound account.
    if (identity && availablePlatforms.size > 0 && rawPendingPlatforms.length === 0) {
      continue
    }

    const pendingPlatforms: WeeklyPlannerPlatform[] = []
    const skippedBrokenPlatforms: Array<{ platform: WeeklyPlannerPlatform; reason: string }> = []
    for (const p of rawPendingPlatforms) {
      const pSlot = identity ? lookupDeviceSlot(slotMap, { platform: p, username: identity }) : null
      const issue = getBrokenDeviceSlotIssue(pSlot, p)
      if (issue) {
        skippedBrokenPlatforms.push({ platform: p, reason: issue.message })
      } else {
        pendingPlatforms.push(p)
      }
    }

    let notReadyReason: string | null = null
    if (!identity) {
      notReadyReason = 'Pilih Akun Konten terlebih dahulu'
    } else if (!slot) {
      notReadyReason = 'Akun belum dipasang ke slot HP'
    } else if (availablePlatforms.size === 0) {
      notReadyReason = 'Belum ada akun TikTok/IG/FB/Shopee aktif untuk username ini'
    } else if (!captionReady) {
      notReadyReason = 'Caption belum diisi'
    } else if (missingLinkCount > 0) {
      notReadyReason = `${missingLinkCount} produk belum punya Link Affiliate`
    } else if (pendingPlatforms.length === 0 && skippedBrokenPlatforms.length > 0) {
      notReadyReason = skippedBrokenPlatforms[0]!.reason
    }

    candidates.push({
      contentId: item.id,
      contentCode: item.contentCode,
      jenis: item.jenis,
      label,
      accountUsername: identity,
      deviceId: slot?.deviceId ?? null,
      deviceName: slot?.deviceName ?? null,
      slotNumber: slot?.slotNumber ?? null,
      captionReady,
      missingLinkCount,
      pendingPlatforms,
      ...(skippedBrokenPlatforms.length > 0 ? { skippedBrokenPlatforms } : {}),
      ready: notReadyReason === null && pendingPlatforms.length > 0,
      notReadyReason,
    })
  }

  // Sort ready candidates first so operators can batch-select immediately.
  candidates.sort((a, b) => {
    if (a.ready !== b.ready) return a.ready ? -1 : 1
    return (b.contentCode ?? '').localeCompare(a.contentCode ?? '')
  })

  return {
    response: {
      startDate,
      days,
      devices,
      blocks,
      candidates,
    },
    busyEntriesByDevice,
  }
}

export async function getMobileWeeklyPlannerData(
  db: DbConnection,
  options?: { startDate?: string | null; now?: number },
): Promise<MobileWeeklyPlannerResponse> {
  const { response } = await buildPlannerSnapshot(db, options)
  return response
}

export async function previewWeeklyBatchPlan(
  db: DbConnection,
  input: {
    contentIds: readonly string[]
    startDate?: string | null
    startHour?: number
    endHour?: number
    maxBlocksPerAccountPerDay?: number
    now?: number
  },
): Promise<{ planned: SimulatedBatchItem[]; skipped: SkippedBatchItem[] }> {
  const now = input.now ?? Date.now()
  const { response, busyEntriesByDevice } = await buildPlannerSnapshot(db, {
    startDate: input.startDate,
    now,
  })
  return simulateWeeklyBatchPlan({
    candidates: response.candidates,
    selectedContentIds: input.contentIds,
    existingBusyEntriesByDevice: busyEntriesByDevice,
    startDate: response.startDate,
    startHour: input.startHour,
    endHour: input.endHour,
    maxBlocksPerAccountPerDay: input.maxBlocksPerAccountPerDay,
    now,
  })
}

export interface CommittedWeeklyBatchResult {
  plannedCount: number
  scheduled: Array<{
    contentId: string
    contentCode: string | null
    accountUsername: string
    deviceName: string
    blockStartAt: string
    platformCount: number
  }>
  failed: Array<{
    contentId: string
    contentCode: string | null
    error: string
  }>
  skipped: SkippedBatchItem[]
}

export async function commitWeeklyBatchPlan(
  db: DbConnection,
  input: {
    contentIds: readonly string[]
    startDate?: string | null
    startHour?: number
    endHour?: number
    maxBlocksPerAccountPerDay?: number
    now?: number
  },
): Promise<CommittedWeeklyBatchResult> {
  const now = input.now ?? Date.now()
  const simulation = await previewWeeklyBatchPlan(db, { ...input, now })

  const scheduled: CommittedWeeklyBatchResult['scheduled'] = []
  const failed: CommittedWeeklyBatchResult['failed'] = []

  for (const item of simulation.planned) {
    const result = await scheduleAllPlatformsForContent(
      db,
      { contentId: item.contentId, startScheduledAt: item.blockStartAt },
      now,
    )
    if (result.ok) {
      scheduled.push({
        contentId: item.contentId,
        contentCode: item.contentCode,
        accountUsername: item.accountUsername,
        deviceName: result.deviceName,
        blockStartAt: result.blockStartAt,
        platformCount: result.scheduled.length,
      })
    } else {
      failed.push({
        contentId: item.contentId,
        contentCode: item.contentCode,
        error: result.error,
      })
    }
  }

  return {
    plannedCount: simulation.planned.length,
    scheduled,
    failed,
    skipped: simulation.skipped,
  }
}
