import 'server-only'
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  mobileDeviceExecutionLogs,
  tiktokCartJobs,
  unggahanCartProducts,
  unggahanProducts,
  unggahans,
  workspaceBridges,
  workspaceDevices,
} from '@/db/schema'
import { getQueueRow } from './api-auto-schedule'
import { createUnggahan, normalizePostUrl, updateUnggahan } from './api-unggahan'
import { detectPlatformByMarker } from './link-validation'
import { syncRowStatus } from './publication-dispatch'
import { getAccountDeviceSlotMap, lookupDeviceSlot } from './workspaces/device-account-slots'

export interface MobileTimelineUpcomingItem {
  id: string
  queueId: string | null
  unggahanId: string | null
  jobKind: 'content_upload' | 'tiktok_cart' | 'mobile_comment'
  contentId: string
  contentCode: string | null
  platform: string
  accountUsername: string
  deviceId: string
  deviceName: string
  slotNumber: 1 | 2 | null
  scheduledAt: string
  status: string
  isExecuting: boolean
}

export interface MobileTimelineHistoryItem {
  id: string
  jobKind: 'content_upload' | 'tiktok_cart' | 'mobile_comment'
  targetId: string
  contentId: string | null
  contentCode: string | null
  platform: string
  accountUsername: string
  deviceId: string
  deviceName: string
  slotNumber: number | null
  scheduledAt: string | null
  startedAt: string | null
  finishedAt: string
  durationMs: number | null
  outcome: string
  resultUrl: string | null
  failureCode: string | null
  failureMessage: string | null
  failureScreenshotKey: string | null
}

export interface MobileTimelineDeviceSummary {
  id: string
  name: string
  state: string
  lastSeenAt: string | null
  batteryPercent: number | null
  freeStorageMb: number | null
  screenLocked: boolean | null
}

export interface MobileScheduleTimelineResponse {
  upcoming: MobileTimelineUpcomingItem[]
  history: MobileTimelineHistoryItem[]
  devices: MobileTimelineDeviceSummary[]
}

/**
 * Cancel an unclaimed scheduled Mobile MCP stage (`status = 'progress'`, `execution = null`),
 * returning it cleanly to `pending` so the time block on the HP is freed immediately.
 */
export async function cancelMobileScheduledStage(
  db: DbConnection,
  input: { queueId: string; kind?: 'main' | 'comment' },
  now = Date.now(),
): Promise<{ ok: true } | { ok: false; error: string; statusCode?: number }> {
  const queueId = input.queueId.trim()
  if (!queueId) return { ok: false, error: 'queueId wajib diisi', statusCode: 400 }

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${queueId}))`)

    const row = await getQueueRow(tx, queueId)
    if (!row) return { ok: false, error: 'Baris antrean tidak ditemukan', statusCode: 404 }

    const stages = await tx
      .select()
      .from(autoScheduleStages)
      .where(
        and(
          eq(autoScheduleStages.queueId, row.id),
          input.kind
            ? eq(autoScheduleStages.kind, input.kind)
            : inArray(autoScheduleStages.kind, ['main', 'comment']),
        ),
      )

    const stage = input.kind
      ? stages[0]
      : (stages.find((s) => s.kind === 'main' && s.providerId === 'mobile-mcp' && s.status === 'progress') ??
        stages.find((s) => s.kind === 'comment' && s.providerId === 'mobile-mcp' && s.status === 'progress') ??
        stages.find((s) => s.kind === 'main') ??
        stages[0])

    if (!stage) return { ok: false, error: 'Stage publikasi tidak ditemukan', statusCode: 404 }
    if (stage.providerId !== 'mobile-mcp' || stage.status !== 'progress') {
      return {
        ok: false,
        error: 'Hanya jadwal Mobile MCP yang sedang antre yang dapat dibatalkan',
        statusCode: 409,
      }
    }
    if (stage.submissionSnapshot?.execution) {
      return {
        ok: false,
        error: 'Jadwal ini sedang dieksekusi di HP — tunggu selesai sebelum membatalkan',
        statusCode: 409,
      }
    }

    const nowIso = new Date(now).toISOString()
    // Conditional SQL guard prevents a cancel-vs-poll TOCTOU race from resetting an actively claimed HP job.
    const updated = await tx
      .update(autoScheduleStages)
      .set({
        status: 'pending',
        scheduledAt: null,
        submittedAt: null,
        externalId: null,
        submissionSnapshot: null,
        failureCode: null,
        failureMessage: null,
        updatedAt: nowIso,
      })
      .where(
        and(
          eq(autoScheduleStages.id, stage.id),
          eq(autoScheduleStages.providerId, 'mobile-mcp'),
          eq(autoScheduleStages.status, 'progress'),
          sql`(${autoScheduleStages.submissionSnapshot} is null or ${autoScheduleStages.submissionSnapshot}->'execution' is null or ${autoScheduleStages.submissionSnapshot}->'execution' = 'null'::jsonb)`,
        ),
      )
      .returning()

    if (updated.length === 0) {
      return {
        ok: false,
        error: 'Jadwal ini sedang dieksekusi di HP — tunggu selesai sebelum membatalkan',
        statusCode: 409,
      }
    }

    await syncRowStatus(tx, row.id, row.platform)
    return { ok: true as const }
  })
}

/**
 * 1-click operator resolution for a `Perlu Cek HP` (`unknown`) Mobile MCP stage or TikTok cart job:
 * - `'published'`: records the live post URL (or marks cart products confirmed) and closes the alert.
 * - `'reset'`: clears the uncertain state so the operator can safely reschedule onto an HP.
 */
export async function resolveUnknownMobileJob(
  db: DbConnection,
  input: {
    targetKind: 'stage' | 'tiktok_cart'
    id: string
    stageKind?: 'main' | 'comment'
    resolution: 'published' | 'reset'
    publishedUrl?: string
    recordedByMemberId?: string | null
  },
  now = Date.now(),
): Promise<
  | { ok: true; status: 'completed' | 'pending' | 'canceled'; unggahanId: string | null }
  | { ok: false; error: string; statusCode?: number }
> {
  const targetId = input.id.trim()
  if (!targetId) return { ok: false, error: 'Target wajib dipilih', statusCode: 400 }
  const nowIso = new Date(now).toISOString()

  if (input.targetKind === 'tiktok_cart') {
    return db.transaction(async (transaction) => {
      const tx = transaction as DbConnection
      const [cartJob] = await tx
        .select()
        .from(tiktokCartJobs)
        .where(eq(tiktokCartJobs.id, targetId))
        .limit(1)
      if (!cartJob) return { ok: false, error: 'Job keranjang TikTok tidak ditemukan', statusCode: 404 }
      if (cartJob.status !== 'unknown') {
        return { ok: false, error: 'Job ini tidak dalam status Perlu Cek HP', statusCode: 409 }
      }

      if (input.resolution === 'published') {
        const [marketed, existingCart] = await Promise.all([
          tx
            .select({ productId: unggahanProducts.productId })
            .from(unggahanProducts)
            .where(eq(unggahanProducts.unggahanId, cartJob.unggahanId)),
          tx
            .select({ productId: unggahanCartProducts.productId })
            .from(unggahanCartProducts)
            .where(eq(unggahanCartProducts.unggahanId, cartJob.unggahanId)),
        ])
        const alreadySet = new Set(existingCart.map((c) => c.productId))
        const missing = marketed.filter((m) => !alreadySet.has(m.productId))
        if (missing.length > 0) {
          await tx.insert(unggahanCartProducts).values(
            missing.map((m) => ({
              id: nanoid(),
              unggahanId: cartJob.unggahanId,
              productId: m.productId,
            })),
          )
        }
        await tx
          .update(unggahans)
          .set({ cartConfirmed: true })
          .where(eq(unggahans.id, cartJob.unggahanId))

        await tx
          .update(tiktokCartJobs)
          .set({
            status: 'completed',
            executionState: null,
            claimHash: null,
            fence: null,
            leaseExpiresAt: null,
            failureCode: null,
            failureMessage: null,
            failureScreenshotKey: null,
            completedAt: nowIso,
            updatedAt: nowIso,
          })
          .where(eq(tiktokCartJobs.id, cartJob.id))

        return { ok: true as const, status: 'completed' as const, unggahanId: cartJob.unggahanId }
      }

      await tx
        .update(tiktokCartJobs)
        .set({
          status: 'canceled',
          executionState: null,
          claimHash: null,
          fence: null,
          leaseExpiresAt: null,
          failureCode: null,
          failureMessage: null,
          updatedAt: nowIso,
        })
        .where(eq(tiktokCartJobs.id, cartJob.id))

      return { ok: true as const, status: 'canceled' as const, unggahanId: cartJob.unggahanId }
    })
  }

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${targetId}))`)

    const row = await getQueueRow(tx, targetId)
    if (!row) return { ok: false, error: 'Baris antrean tidak ditemukan', statusCode: 404 }

    const candidateStages = await tx
      .select()
      .from(autoScheduleStages)
      .where(
        and(
          eq(autoScheduleStages.queueId, row.id),
          input.stageKind
            ? eq(autoScheduleStages.kind, input.stageKind)
            : inArray(autoScheduleStages.kind, ['main', 'comment']),
        ),
      )
    const stage = input.stageKind
      ? candidateStages[0]
      : (candidateStages.find((s) => s.kind === 'main' && s.status === 'unknown') ??
        candidateStages.find((s) => s.kind === 'comment' && s.status === 'unknown') ??
        candidateStages.find((s) => s.kind === 'main') ??
        candidateStages[0])
    if (!stage) return { ok: false, error: 'Stage publikasi tidak ditemukan', statusCode: 404 }
    if (stage.status !== 'unknown') {
      return { ok: false, error: 'Stage ini tidak dalam status Perlu Cek HP', statusCode: 409 }
    }

    const clearedSnapshot = stage.submissionSnapshot
      ? {
          ...stage.submissionSnapshot,
          execution: null,
          lastFailureScreenshotKey:
            input.resolution === 'published' ? null : stage.submissionSnapshot.lastFailureScreenshotKey ?? null,
        }
      : null

    if (input.resolution === 'reset') {
      await tx
        .update(autoScheduleStages)
        .set({
          status: 'pending',
          scheduledAt: null,
          failureCode: null,
          failureMessage: null,
          submissionSnapshot: clearedSnapshot,
          updatedAt: nowIso,
        })
        .where(eq(autoScheduleStages.id, stage.id))
      await syncRowStatus(tx, row.id, row.platform)
      return { ok: true as const, status: 'pending' as const, unggahanId: null }
    }

    const normalizedUrl =
      normalizePostUrl(input.publishedUrl ?? '') ??
      (stage.kind === 'comment' ? normalizePostUrl(row.publishedUrl ?? '') : null)
    if (!normalizedUrl) {
      return { ok: false, error: 'Tempel link postingan yang valid terlebih dahulu', statusCode: 400 }
    }
    const detected = detectPlatformByMarker(normalizedUrl)
    if (detected !== null && detected !== row.platform) {
      return {
        ok: false,
        error: `Link tidak sesuai dengan platform ${row.platform}`,
        statusCode: 400,
      }
    }

    if (stage.kind === 'comment') {
      const existingUnggahanId =
        row.unggahanId ??
        (
          await tx
            .select({ id: unggahans.id })
            .from(unggahans)
            .where(and(eq(unggahans.contentId, row.contentId), eq(unggahans.platform, row.platform)))
            .limit(1)
        )[0]?.id ??
        null
      const postedComment = stage.submissionSnapshot?.reply?.trim() || null
      if (existingUnggahanId && postedComment) {
        await tx
          .update(unggahans)
          .set({ commentText: postedComment })
          .where(eq(unggahans.id, existingUnggahanId))
      }
      await tx
        .update(autoScheduleStages)
        .set({
          status: 'completed',
          method: 'auto',
          resultUrl: normalizedUrl,
          resultAt: nowIso,
          timePrecision: 'instant',
          failureCode: null,
          failureMessage: null,
          submissionSnapshot: clearedSnapshot,
          ...(input.recordedByMemberId ? { recordedByMemberId: input.recordedByMemberId } : {}),
          updatedAt: nowIso,
        })
        .where(eq(autoScheduleStages.id, stage.id))
      await syncRowStatus(tx, row.id, row.platform)
      return { ok: true as const, status: 'completed' as const, unggahanId: existingUnggahanId }
    }

    const postedCaption = stage.submissionSnapshot?.caption || row.caption
    const existingUnggahanId =
      row.unggahanId ??
      (
        await tx
          .select({ id: unggahans.id })
          .from(unggahans)
          .where(and(eq(unggahans.contentId, row.contentId), eq(unggahans.platform, row.platform)))
          .limit(1)
      )[0]?.id ??
      null

    let unggahanId: string
    if (existingUnggahanId) {
      unggahanId = existingUnggahanId
      await updateUnggahan(tx, unggahanId, {
        linkUpload: normalizedUrl,
        uploadedAt: nowIso,
        caption: postedCaption,
        method: 'auto',
        ...(input.recordedByMemberId ? { picMemberId: input.recordedByMemberId } : {}),
        ...(row.platform === 'shopee' ? { cartConfirmed: true } : {}),
      })
    } else {
      unggahanId = await createUnggahan(tx, {
        contentId: row.contentId,
        platform: row.platform,
        socialAccountId: row.accountId,
        linkUpload: normalizedUrl,
        uploadedAt: nowIso,
        caption: postedCaption,
        productIds: row.productIds,
        method: 'auto',
        ...(input.recordedByMemberId ? { picMemberId: input.recordedByMemberId } : {}),
        ...(row.platform === 'shopee' ? { cartConfirmed: true } : {}),
      })
    }

    await tx
      .update(unggahans)
      .set({
        providerId: stage.providerId ?? 'mobile-mcp',
        providerPostId: stage.externalId ?? null,
        providerAccountId: stage.providerAccountId ?? null,
      })
      .where(eq(unggahans.id, unggahanId))

    await tx
      .update(autoScheduleQueue)
      .set({ unggahanId, publishedUrl: normalizedUrl, failureReason: null, updatedAt: nowIso })
      .where(eq(autoScheduleQueue.id, row.id))

    await tx
      .update(autoScheduleStages)
      .set({
        status: 'completed',
        method: 'auto',
        resultUrl: normalizedUrl,
        resultAt: nowIso,
        timePrecision: 'instant',
        failureCode: null,
        failureMessage: null,
        submissionSnapshot: clearedSnapshot,
        ...(input.recordedByMemberId ? { recordedByMemberId: input.recordedByMemberId } : {}),
        ...(row.platform === 'shopee' ? { cartConfirmed: true } : {}),
        updatedAt: nowIso,
      })
      .where(eq(autoScheduleStages.id, stage.id))

    await syncRowStatus(tx, row.id, row.platform)
    return { ok: true as const, status: 'completed' as const, unggahanId }
  })
}

/**
 * Load unified upcoming HP schedule (uploads + delayed TikTok cart jobs),
 * recent execution audit logs, and device health summaries for `/content`.
 */
export async function getMobileScheduleTimeline(
  db: DbConnection,
): Promise<MobileScheduleTimelineResponse> {
  const [stageRows, cartRows, historyRows, deviceRows, slotMap] = await Promise.all([
    db
      .select({
        stageId: autoScheduleStages.id,
        stageKind: autoScheduleStages.kind,
        queueId: autoScheduleQueue.id,
        contentId: autoScheduleQueue.contentId,
        contentCode: contents.contentCode,
        platform: autoScheduleQueue.platform,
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
        unggahanId: tiktokCartJobs.unggahanId,
        contentId: tiktokCartJobs.contentId,
        contentCode: contents.contentCode,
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
      .select()
      .from(mobileDeviceExecutionLogs)
      .orderBy(desc(mobileDeviceExecutionLogs.finishedAt), desc(mobileDeviceExecutionLogs.createdAt))
      .limit(50),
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
    getAccountDeviceSlotMap(db),
  ])

  const deviceNameById = new Map(deviceRows.map((d) => [d.id, d.name]))

  const upcoming: MobileTimelineUpcomingItem[] = [
    ...stageRows.map((row) => {
      const handle = row.accountUsername.replace(/^@+/, '')
      const slot = lookupDeviceSlot(slotMap, { platform: row.platform, username: handle })
      const deviceId = row.deviceId ?? slot?.deviceId ?? ''
      return {
        id: row.stageId,
        queueId: row.queueId,
        unggahanId: null,
        jobKind: row.stageKind === 'comment' ? ('mobile_comment' as const) : ('content_upload' as const),
        contentId: row.contentId,
        contentCode: row.contentCode,
        platform: row.platform,
        accountUsername: handle,
        deviceId,
        deviceName: deviceNameById.get(deviceId) ?? slot?.deviceName ?? 'HP Kantor',
        slotNumber: row.submissionSnapshot?.deviceSlotNumber ?? slot?.slotNumber ?? null,
        scheduledAt: row.scheduledAt!,
        status: row.status,
        isExecuting: Boolean(row.submissionSnapshot?.execution),
      }
    }),
    ...cartRows.map((row) => {
      const handle = row.accountUsername.replace(/^@+/, '')
      const slot = lookupDeviceSlot(slotMap, { platform: 'tiktok', username: handle })
      return {
        id: row.jobId,
        queueId: null,
        unggahanId: row.unggahanId,
        jobKind: 'tiktok_cart' as const,
        contentId: row.contentId,
        contentCode: row.contentCode,
        platform: 'tiktok',
        accountUsername: handle,
        deviceId: row.deviceId,
        deviceName: deviceNameById.get(row.deviceId) ?? slot?.deviceName ?? 'HP Kantor',
        slotNumber: slot?.slotNumber ?? null,
        scheduledAt: row.scheduledAt,
        status: row.status,
        isExecuting: Boolean(row.executionState),
      }
    }),
  ].sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))

  const history: MobileTimelineHistoryItem[] = historyRows.map((row) => ({
    id: row.id,
    jobKind:
      row.jobKind === 'tiktok_cart'
        ? 'tiktok_cart'
        : row.jobKind === 'mobile_comment'
          ? 'mobile_comment'
          : 'content_upload',
    targetId: row.targetId,
    contentId: row.contentId,
    contentCode: row.contentCode,
    platform: row.platform,
    accountUsername: row.accountUsername,
    deviceId: row.deviceId,
    deviceName: row.deviceName,
    slotNumber: row.slotNumber,
    scheduledAt: row.scheduledAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    durationMs: row.durationMs,
    outcome: row.outcome,
    resultUrl: row.resultUrl,
    failureCode: row.failureCode,
    failureMessage: row.failureMessage,
    failureScreenshotKey: row.failureScreenshotKey,
  }))

  return { upcoming, history, devices: deviceRows }
}
