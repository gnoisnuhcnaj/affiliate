import 'server-only'
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  contentProducts,
  contents,
  productAffiliateLinks,
  tiktokCartJobs,
  unggahans,
  workspaceBridges,
  workspaceDevices,
} from '@/db/schema'
import { EMPTY_CROSSPOST_SETTING, getAccountCrossPostPrefsMap } from './account-crosspost-prefs'
import { accountIdentityKey, normalizeUsername } from './auto-schedule'
import { BUSINESS_TIMEZONE, businessDateToday } from './day-window'
import {
  DEVICE_ONLINE_WINDOW_MS,
  getBrokenDeviceSlotIssue,
  type AccountDeviceSlotSummary,
  photoPhoneKey,
} from './device-slot-types'
import {
  MOBILE_CAROUSEL_UNSUPPORTED,
  WEEKLY_PLANNER_PLATFORM_ORDER,
  formatPlatformDurationWindow,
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
import { listPhotoPhones } from './mobile-flows'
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

function formatPlannerPlatformLabel(platform: WeeklyPlannerPlatform): string {
  if (platform === 'tiktok') return 'TikTok'
  if (platform === 'instagram') return 'Instagram'
  if (platform === 'facebook') return 'Facebook'
  return 'Shopee'
}

interface PlannerInternalSnapshot {
  response: MobileWeeklyPlannerResponse
  busyEntriesByDevice: Record<string, DeviceCalendarBusyEntry[]>
}

async function buildPlannerSnapshot(
  db: DbConnection,
  options?: {
    startDate?: string | null
    now?: number
    /** Restrict candidate queries to these specific Content IDs (used by batch preview/commit). */
    candidateContentIds?: readonly string[]
    /** Skip terminal history and device telemetry when only active collision slots + candidates are needed. */
    activeOnly?: boolean
  },
): Promise<PlannerInternalSnapshot> {
  const now = options?.now ?? Date.now()
  const todayKey = businessDateToday(new Date(now))
  const startDate = normalizeWibDateKey(options?.startDate, todayKey)
  const dayKeys = Array.from({ length: 7 }, (_, i) => shiftWibDateKey(startDate, i))
  const dayKeySet = new Set(dayKeys)
  const activeOnly = options?.activeOnly === true
  const candidateContentIds = options?.candidateContentIds

  // Pad the 7-day WIB window by ±1 calendar day for SQL text-range filtering so both
  // UTC (`Z`) and explicit offset (`+07:00`) ISO timestamps inside the week always match
  // while historical terminal rows outside the window are pruned at the DB layer.
  const windowQueryStart = `${shiftWibDateKey(startDate, -1)}T00:00:00`
  const windowQueryEnd = `${shiftWibDateKey(startDate, 8)}T00:00:00`

  const stageStatusFilter = activeOnly
    ? inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown'])
    : or(
        inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown']),
        and(
          inArray(autoScheduleStages.status, ['completed', 'failed']),
          gte(autoScheduleStages.scheduledAt, windowQueryStart),
          lt(autoScheduleStages.scheduledAt, windowQueryEnd),
        ),
      )

  const cartStatusFilter = activeOnly
    ? inArray(tiktokCartJobs.status, ['scheduled', 'running', 'unknown'])
    : or(
        inArray(tiktokCartJobs.status, ['scheduled', 'running', 'unknown']),
        and(
          inArray(tiktokCartJobs.status, ['completed', 'failed', 'missed']),
          gte(tiktokCartJobs.scheduledAt, windowQueryStart),
          lt(tiktokCartJobs.scheduledAt, windowQueryEnd),
        ),
      )

  const [
    deviceRows,
    slotMap,
    stageRows,
    cartRows,
    contentRows,
    activeAccountRows,
    captionTemplate,
    crossPostPrefsMap,
    photoPhones,
  ] = await Promise.all([
    activeOnly
      ? Promise.resolve([])
      : db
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
        accountGroupName: accounts.groupName,
        deviceId: autoScheduleStages.providerAccountId,
        scheduledAt: autoScheduleStages.scheduledAt,
        status: autoScheduleStages.status,
        deviceSlotNumber: sql<number | null>`CASE WHEN (${autoScheduleStages.submissionSnapshot}->>'deviceSlotNumber') = '1' THEN 1 WHEN (${autoScheduleStages.submissionSnapshot}->>'deviceSlotNumber') = '2' THEN 2 ELSE NULL END`,
        isExecuting: sql<boolean>`(${autoScheduleStages.submissionSnapshot} IS NOT NULL AND (${autoScheduleStages.submissionSnapshot}->'execution') IS NOT NULL AND jsonb_typeof(${autoScheduleStages.submissionSnapshot}->'execution') <> 'null')`,
      })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
      .innerJoin(accounts, eq(accounts.id, autoScheduleQueue.accountId))
      .where(
        and(
          eq(autoScheduleStages.providerId, 'mobile-mcp'),
          inArray(autoScheduleStages.kind, ['main', 'comment']),
          isNotNull(autoScheduleStages.scheduledAt),
          stageStatusFilter,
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
        accountGroupName: accounts.groupName,
        deviceId: tiktokCartJobs.deviceId,
        scheduledAt: tiktokCartJobs.scheduledAt,
        status: tiktokCartJobs.status,
        executionState: tiktokCartJobs.executionState,
      })
      .from(tiktokCartJobs)
      .innerJoin(contents, eq(contents.id, tiktokCartJobs.contentId))
      .innerJoin(accounts, eq(accounts.id, tiktokCartJobs.accountId))
      .where(cartStatusFilter)
      .orderBy(asc(tiktokCartJobs.scheduledAt)),
    candidateContentIds !== undefined
      ? candidateContentIds.length === 0
        ? Promise.resolve([])
        : db
            .select({
              id: contents.id,
              contentCode: contents.contentCode,
              judul: contents.judul,
              jenis: contents.jenis,
              accountUsername: contents.accountUsername,
              uploadedAt: contents.uploadedAt,
            })
            .from(contents)
            .where(inArray(contents.id, [...candidateContentIds]))
            .orderBy(desc(contents.uploadedAt))
      : db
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
        id: accounts.id,
        username: accounts.username,
        groupName: accounts.groupName,
        platform: accounts.platform,
      })
      .from(accounts)
      .where(
        and(
          isNull(accounts.archivedAt),
          inArray(accounts.platform, [...WEEKLY_PLANNER_PLATFORM_ORDER]),
        ),
      ),
    getCaptionTemplate(db),
    getAccountCrossPostPrefsMap(db),
    listPhotoPhones(db),
  ])

  const contentIds = contentRows.map((row) => row.id)
  const [contentProductRows, affiliateLinkRows, draftRows, uploadedRows, allMainStages] =
    contentIds.length === 0
      ? [[], [], [], [], []]
      : await Promise.all([
          db
            .select({
              contentId: contentProducts.contentId,
              productId: contentProducts.productId,
              productName: contentProducts.productName,
              brand: contentProducts.brand,
              position: contentProducts.position,
            })
            .from(contentProducts)
            .where(inArray(contentProducts.contentId, contentIds))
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
            .from(autoSchedulePublications)
            .where(inArray(autoSchedulePublications.contentId, contentIds)),
          db
            .select({
              contentId: unggahans.contentId,
              platform: unggahans.platform,
            })
            .from(unggahans)
            .where(inArray(unggahans.contentId, contentIds)),
          db
            .select({
              contentId: autoScheduleQueue.contentId,
              platform: autoScheduleQueue.platform,
              status: autoScheduleStages.status,
            })
            .from(autoScheduleStages)
            .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
            .where(
              and(
                eq(autoScheduleStages.kind, 'main'),
                inArray(autoScheduleQueue.contentId, contentIds),
                inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown', 'completed']),
              ),
            ),
        ])

  // Derive per-device slot labels and broken session counts directly from `slotMap`
  // instead of querying `workspace_device_account_slots` and `device_platform_account_slots` twice.
  const slotsByDevice = new Map<string, { slot1: string | null; slot2: string | null }>()
  for (const [key, summary] of slotMap.entries()) {
    if (!key.startsWith('legacy:')) continue
    const identity = key.slice('legacy:'.length)
    const entry = slotsByDevice.get(summary.deviceId) ?? { slot1: null, slot2: null }
    if (summary.slotNumber === 1) entry.slot1 = identity
    if (summary.slotNumber === 2) entry.slot2 = identity
    slotsByDevice.set(summary.deviceId, entry)
  }
  const sessionIssuesByDevice = new Map<string, number>()
  for (const [key, summary] of slotMap.entries()) {
    if (key.startsWith('platform:')) {
      const firstSep = key.indexOf(':')
      const secondSep = key.indexOf(':', firstSep + 1)
      if (secondSep > firstSep) {
        const platform = key.slice(firstSep + 1, secondSep)
        const handle = key.slice(secondSep + 1)
        const entry = slotsByDevice.get(summary.deviceId) ?? { slot1: null, slot2: null }
        if (summary.slotNumber === 1 && (!entry.slot1 || platform === 'tiktok')) entry.slot1 = handle
        if (summary.slotNumber === 2 && (!entry.slot2 || platform === 'tiktok')) entry.slot2 = handle
        slotsByDevice.set(summary.deviceId, entry)
      }
    } else if (key.startsWith('id:')) {
      if (
        summary.sessionStatus === 'logged_out' ||
        summary.sessionStatus === 'app_missing' ||
        summary.sessionStatus === 'mismatch'
      ) {
        sessionIssuesByDevice.set(summary.deviceId, (sessionIssuesByDevice.get(summary.deviceId) ?? 0) + 1)
      }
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

  const deviceNameById = new Map(devices.map((d) => [d.id, d.name]))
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
    // Only active/in-flight/uncertain items occupy collision slots in `busyEntriesByDevice`.
    // Completed, failed, and missed rows still render on the 7-day calendar for visibility.
    const occupiesBusySlot =
      entry.jobKind === 'tiktok_cart'
        ? entry.status === 'scheduled' || entry.status === 'running' || entry.status === 'unknown'
        : entry.status === 'submitting' || entry.status === 'progress' || entry.status === 'unknown'
    if (occupiesBusySlot) {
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
    }

    const parts = wibDateAndHourFromIso(entry.scheduledAt)
    if (!parts || !dayKeySet.has(parts.date)) return
    const duration = formatPlatformDurationWindow(entry.scheduledAt)
    // Group by (date, hour, accountUsername) so all platforms belonging to one account
    // inside a 1-hour window stay unified in a single block and never split across cards.
    const blockKey = `${parts.date}:${parts.hour}:${normalizeUsername(entry.accountUsername)}`
    const existing = blocksMap.get(blockKey)
    const item = {
      id: entry.id,
      queueId: entry.queueId,
      jobKind: entry.jobKind,
      contentId: entry.contentId,
      contentCode: entry.contentCode,
      platform: entry.platform,
      deviceId: entry.deviceId,
      deviceName: deviceNameById.get(entry.deviceId) ?? entry.deviceId,
      scheduledAt: entry.scheduledAt,
      wibMinute: duration?.start ?? `${String(parts.hour).padStart(2, '0')}:${parts.minute}`,
      wibEndMinute: duration?.end ?? `${String((parts.hour + 1) % 24).padStart(2, '0')}:00`,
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
    const handle = accountIdentityKey({
      username: row.accountUsername,
      groupName: row.accountGroupName,
    })
    const slot = lookupDeviceSlot(slotMap, {
      id: row.accountId,
      platform: row.platform,
      username: row.accountUsername,
    })
    const deviceId = row.deviceId ?? slot?.deviceId ?? ''
    const slotNumber: 1 | 2 | null =
      row.deviceSlotNumber === 1 || row.deviceSlotNumber === 2
        ? row.deviceSlotNumber
        : (slot?.slotNumber ?? null)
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
      slotNumber,
      scheduledAt: row.scheduledAt!,
      status: row.status,
      isExecuting: Boolean(row.isExecuting),
    })
  }

  for (const row of cartRows) {
    const handle = accountIdentityKey({
      username: row.accountUsername,
      groupName: row.accountGroupName,
    })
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
    return a.accountUsername.localeCompare(b.accountUsername)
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
  const accountsByIdentityPlatform = new Map<
    string,
    Map<WeeklyPlannerPlatform, { id: string; username: string }>
  >()
  for (const acc of activeAccountRows) {
    const id = accountIdentityKey(acc)
    const set = platformsByIdentity.get(id) ?? new Set<WeeklyPlannerPlatform>()
    const byPlatform =
      accountsByIdentityPlatform.get(id) ??
      new Map<WeeklyPlannerPlatform, { id: string; username: string }>()
    if ((WEEKLY_PLANNER_PLATFORM_ORDER as readonly string[]).includes(acc.platform)) {
      const platform = acc.platform as WeeklyPlannerPlatform
      set.add(platform)
      if (!byPlatform.has(platform)) {
        byPlatform.set(platform, { id: acc.id, username: acc.username })
      }
    }
    platformsByIdentity.set(id, set)
    accountsByIdentityPlatform.set(id, byPlatform)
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
    const identityAccounts = identity ? accountsByIdentityPlatform.get(identity) : undefined
    const publishedSet = publishedByContent.get(item.id) ?? new Set<string>()
    const busySet = busyPlatformsByContent.get(item.id) ?? new Set<string>()

    const crossPostPrefs =
      identity && Object.hasOwn(crossPostPrefsMap, identity)
        ? crossPostPrefsMap[identity]!
        : EMPTY_CROSSPOST_SETTING
    const skipFacebookViaCrossPost =
      crossPostPrefs.instagramToFacebook &&
      (availablePlatforms.has('instagram') || publishedSet.has('instagram'))

    const rawPendingPlatforms = WEEKLY_PLANNER_PLATFORM_ORDER.filter(
      (p) =>
        availablePlatforms.has(p) &&
        !publishedSet.has(p) &&
        !busySet.has(p) &&
        !(p === 'facebook' && skipFacebookViaCrossPost),
    )

    // Skip items that already finished or scheduled all available platforms on their bound account.
    if (identity && availablePlatforms.size > 0 && rawPendingPlatforms.length === 0) {
      continue
    }

    const hasAnyBoundSlot =
      slot !== null ||
      [...(identityAccounts?.entries() ?? [])].some(
        ([platform, acc]) =>
          lookupDeviceSlot(slotMap, { id: acc.id, platform, username: acc.username }) !== null,
      )

    const pendingPlatforms: WeeklyPlannerPlatform[] = []
    const platformDeviceIds: Partial<Record<WeeklyPlannerPlatform, string>> = {}
    const platformDeviceNames: Partial<Record<WeeklyPlannerPlatform, string>> = {}
    const skippedBrokenPlatforms: Array<{ platform: WeeklyPlannerPlatform; reason: string }> = []
    let primaryBoundSlot: AccountDeviceSlotSummary | null = null

    for (const p of rawPendingPlatforms) {
      const acc = identityAccounts?.get(p)
      const pSlot = identity
        ? lookupDeviceSlot(slotMap, {
            id: acc?.id,
            platform: p,
            username: acc?.username ?? identity,
          })
        : null
      if (!pSlot) {
        if (hasAnyBoundSlot) {
          skippedBrokenPlatforms.push({
            platform: p,
            reason: `Akun ${formatPlannerPlatformLabel(p)} @${identity} belum terpasang ke slot HP`,
          })
        }
        continue
      }
      const issue = getBrokenDeviceSlotIssue(pSlot, p)
      if (issue) {
        skippedBrokenPlatforms.push({ platform: p, reason: issue.message })
      } else if (item.jenis === 'carousel' && !photoPhones.has(photoPhoneKey(pSlot.deviceId, p))) {
        skippedBrokenPlatforms.push({ platform: p, reason: MOBILE_CAROUSEL_UNSUPPORTED })
      } else {
        pendingPlatforms.push(p)
        platformDeviceIds[p] = pSlot.deviceId
        platformDeviceNames[p] = pSlot.deviceName
        if (!primaryBoundSlot) primaryBoundSlot = pSlot
      }
    }

    let notReadyReason: string | null = null
    if (!identity) {
      notReadyReason = 'Pilih Akun Konten terlebih dahulu'
    } else if (!hasAnyBoundSlot) {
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

    const distinctCandidateDeviceNames = [
      ...new Set(Object.values(platformDeviceNames).filter((name): name is string => Boolean(name))),
    ]
    const resolvedDeviceId = primaryBoundSlot?.deviceId ?? slot?.deviceId ?? null
    const resolvedDeviceName =
      distinctCandidateDeviceNames.length > 0
        ? distinctCandidateDeviceNames.join(', ')
        : (slot?.deviceName ?? null)
    const resolvedSlotNumber = primaryBoundSlot?.slotNumber ?? slot?.slotNumber ?? null

    candidates.push({
      contentId: item.id,
      contentCode: item.contentCode,
      jenis: item.jenis,
      label,
      accountUsername: identity,
      deviceId: resolvedDeviceId,
      deviceName: resolvedDeviceName,
      slotNumber: resolvedSlotNumber,
      captionReady,
      missingLinkCount,
      pendingPlatforms,
      ...(Object.keys(platformDeviceIds).length > 0 ? { platformDeviceIds } : {}),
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
  const normalizedIds = [...new Set(input.contentIds.map((id) => id.trim()).filter(Boolean))]
  if (normalizedIds.length === 0) return { planned: [], skipped: [] }

  const now = input.now ?? Date.now()
  const { response, busyEntriesByDevice } = await buildPlannerSnapshot(db, {
    startDate: input.startDate,
    now,
    candidateContentIds: normalizedIds,
    activeOnly: true,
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
