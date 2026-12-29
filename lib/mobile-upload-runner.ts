import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { NextResponse } from 'next/server'
import { isMobileFlowTarget, shopeeSearchName, uploadKindFor } from '@/connector/protocol/mobile-flow'
import { getDbOrThrow, type DbConnection } from '@/db'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  contentProducts,
  contents,
  devicePlatformAccountSlots,
  devicePlatformStates,
  mobileDeviceExecutionLogs,
  products,
  publicationAttempts,
  tiktokCartJobs,
  unggahanCartProducts,
  unggahanProducts,
  unggahans,
  workspaceBridges,
  workspaceDeviceAccountSlots,
  workspaceDevices,
} from '@/db/schema'
import {
  MOBILE_SCHEDULE_MISSED_GRACE_MS,
  MOBILE_UPLOAD_LEASE_GRACE_MS,
  MOBILE_UPLOAD_LEASE_MS,
  mobileUploadJobRequestSchema,
  type ClaimedDeviceAccountCheck,
  type ClaimedMetricsSyncItem,
  type ClaimedMobileUploadJob,
  type CompleteMetricsSyncItem,
  type DevicePlatformCheckResult,
  type DeviceTelemetryItem,
  type MobileCommentOutcome,
} from '@/connector/protocol/mobile-upload-jobs'
import { getQueueRow } from './api-auto-schedule'
import { createUnggahan, normalizePostUrl, updateUnggahan } from './api-unggahan'
import { recordSnapshot } from './api-unggahan-metrics'
import { accountIdentityKey, normalizeUsername } from './auto-schedule'
import { readAuthJson } from './auth/request-security'
import type { MobileExecutionState, SubmissionSnapshot } from './buffer-recovery-types'
import {
  DEVICE_ACCOUNT_CHECK_STALE_MS,
  doesDetectedHandleMatchAccount,
  isMobileMcpPlatform,
  lookupDeviceSlot,
  type DevicePlatformSessionStatus,
  type MobileMcpPlatform,
} from './device-slot-types'
import { NEW_PHONE_NAME } from '@/connector/protocol/usb-phones'
import { detectPlatformByMarker } from './link-validation'
import { recordConnectorBridgeRuntime } from './connector-bridge-status'
import { getMobileCalibrationConfig } from './mobile-calibration-server'
import { decodeFailureScreenshot, privateMobileScreenshotObjectKey } from './mobile-failure-screenshot'
import {
  completeFlowPreparation,
  completeFlowRun,
  openUploadFlowRun,
  pollDueFlowRuns,
  reportConnectorFlowStep,
} from './mobile-flow-runs'
import { listPhonesInCalibration } from './mobile-flows'
import { authenticateMobileUploadBridge } from './mobile-upload-media'
import { mediaKindFor } from './photos'
import { syncRowStatus } from './publication-dispatch'
import { contentMediaKeys } from './publication-media'
import { composeCommentBlocks, listPublicationLinks } from './publication-draft'
import {
  buildDeviceAccountBlocks,
  DEVICE_SCHEDULE_BUFFER_MINUTES,
  type DeviceCalendarBusyEntry,
} from './publication-scheduling'
import { deleteStorageObject, objectStorageConfigured, uploadPhoto } from './r2'
import { listActiveDeviceScheduleEntries } from './tiktok-cart-scheduling'
import { getAccountDeviceSlotMap } from './workspaces/device-account-slots'
import type { VerifiedBridgeScope } from './workspaces/device-jobs'
import {
  WorkspaceAccessError,
  WorkspaceConflictError,
  WorkspaceInputError,
  WorkspaceNotFoundError,
} from './workspaces/errors'

const ACTIVE_JOB_PREFIX = 'mobile_upload:'
const ACTIVE_CART_JOB_PREFIX = 'tiktok_cart:'
const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' } as const

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function activeJobTag(stageId: string): string {
  return `${ACTIVE_JOB_PREFIX}${stageId}`
}

function activeCartJobTag(jobId: string): string {
  return `${ACTIVE_CART_JOB_PREFIX}${jobId}`
}

function parseActiveMobileJob(
  activeJobId: string | null,
): { kind: 'content_upload' | 'tiktok_cart'; id: string } | null {
  if (!activeJobId) return null
  if (activeJobId.startsWith(ACTIVE_JOB_PREFIX)) {
    const id = activeJobId.slice(ACTIVE_JOB_PREFIX.length)
    return id.length > 0 ? { kind: 'content_upload', id } : null
  }
  if (activeJobId.startsWith(ACTIVE_CART_JOB_PREFIX)) {
    const id = activeJobId.slice(ACTIVE_CART_JOB_PREFIX.length)
    return id.length > 0 ? { kind: 'tiktok_cart', id } : null
  }
  return null
}

async function resolveSelfCommentForContent(
  tx: DbConnection,
  contentId: string,
  snapshotReply?: string | null,
): Promise<string> {
  if (snapshotReply && snapshotReply.trim().length > 0) return snapshotReply.trim()
  const [[draft], links] = await Promise.all([
    tx
      .select({
        commentText: autoSchedulePublications.commentText,
        commentBlocks: autoSchedulePublications.commentBlocks,
      })
      .from(autoSchedulePublications)
      .where(eq(autoSchedulePublications.contentId, contentId))
      .limit(1),
    listPublicationLinks(tx, contentId),
  ])
  if (!draft && links.length === 0) return ''
  return composeCommentBlocks(draft?.commentBlocks ?? [], links, draft?.commentText ?? '').trim()
}

async function logMobileDeviceExecution(
  tx: DbConnection,
  entry: {
    workspaceId: string
    deviceId: string
    deviceName: string
    slotNumber: number | null
    jobKind: 'content_upload' | 'tiktok_cart' | 'mobile_comment'
    targetId: string
    contentId: string | null
    contentCode: string | null
    platform: string
    accountUsername: string
    scheduledAt: string | null
    startedAt: string | null
    now: number
    outcome: 'published' | 'cart_attached' | 'comment_posted' | 'failed' | 'uncertain' | 'missed'
    resultUrl?: string | null
    failureCode?: string | null
    failureMessage?: string | null
    failureScreenshotKey?: string | null
  },
): Promise<void> {
  const startedMs = entry.startedAt ? Date.parse(entry.startedAt) : NaN
  const durationMs = Number.isFinite(startedMs) ? Math.max(0, entry.now - startedMs) : null
  await tx.insert(mobileDeviceExecutionLogs).values({
    id: nanoid(),
    workspaceId: entry.workspaceId,
    deviceId: entry.deviceId,
    deviceName: entry.deviceName,
    slotNumber: entry.slotNumber,
    jobKind: entry.jobKind,
    targetId: entry.targetId,
    contentId: entry.contentId,
    contentCode: entry.contentCode,
    platform: entry.platform,
    accountUsername: entry.accountUsername.replace(/^@+/, ''),
    scheduledAt: entry.scheduledAt,
    startedAt: entry.startedAt,
    finishedAt: new Date(entry.now).toISOString(),
    durationMs,
    outcome: entry.outcome,
    resultUrl: entry.resultUrl ?? null,
    failureCode: entry.failureCode ?? null,
    failureMessage: entry.failureMessage ?? null,
    failureScreenshotKey: entry.failureScreenshotKey ?? null,
  })
}

/**
 * Missed-Window Guard (anti-serobot):
 * Rejects overdue jobs that are more than 60 minutes late OR more than 15 minutes late
 * when executing now would encroach on another account's active 1-hour session block.
 */
function checkMissedScheduleWindow(
  scheduledAtIso: string,
  accountIdentity: string,
  activeEntries: readonly DeviceCalendarBusyEntry[],
  now: number,
): string | null {
  const scheduledMs = Date.parse(scheduledAtIso)
  if (!Number.isFinite(scheduledMs)) return null
  const latenessMs = now - scheduledMs
  if (latenessMs > MOBILE_SCHEDULE_MISSED_GRACE_MS) {
    return 'Jadwal terlewat lebih dari 60 menit karena HP offline atau sibuk — jadwalkan ulang ke blok kosong'
  }
  const bufferMs = DEVICE_SCHEDULE_BUFFER_MINUTES * 60_000
  if (latenessMs > bufferMs) {
    const blocks = buildDeviceAccountBlocks(activeEntries)
    const encroached = blocks.find(
      (block) =>
        block.identityUsername !== accountIdentity &&
        now >= block.startMs - bufferMs &&
        now < block.endMs,
    )
    if (encroached) {
      return `Jadwal terlewat karena masuk ke blok 1 jam akun @${encroached.identityUsername} — jadwalkan ulang ke blok kosong`
    }
  }
  return null
}

function baseSnapshotForStage(
  existing: SubmissionSnapshot | null,
  fallback: {
    caption: string
    deviceId: string
    slotNumber: 1 | 2
    identityUsername: string
  },
): SubmissionSnapshot {
  if (existing) return existing
  return {
    version: 1,
    publicationMode: 'mobile_device',
    caption: fallback.caption,
    mediaKeys: [],
    mediaUrls: [],
    draftRevision: 1,
    providerId: 'mobile-mcp',
    channelId: fallback.deviceId,
    organizationId: null,
    deviceId: fallback.deviceId,
    deviceSlotNumber: fallback.slotNumber,
    identityUsername: fallback.identityUsername,
  }
}

/**
 * Poll due Mobile MCP scheduled jobs for all online phones attached to this bridge.
 *
 * Claims at most ONE due job per phone (strictly serial per HP via `workspace_devices.active_job_id`
 * and per-device advisory locks) while returning jobs for multiple idle phones in one batch so the
 * Windows Connector can execute 2–5 phones concurrently in parallel.
 */
export async function pollDueMobileUploadJobs(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  onlineSerials: readonly string[],
  now = Date.now(),
  deviceTelemetry?: readonly DeviceTelemetryItem[],
): Promise<ClaimedMobileUploadJob[]> {
  const uniqueSerials = [...new Set(onlineSerials)].sort((a, b) => a.localeCompare(b))
  if (uniqueSerials.length === 0) return []

  const telemetryBySerial = new Map<string, DeviceTelemetryItem>()
  for (const item of deviceTelemetry ?? []) {
    telemetryBySerial.set(item.serial, item)
  }

  const slotMap = await getAccountDeviceSlotMap(db, scope.workspaceId)
  const nowIso = new Date(now).toISOString()
  const claimed: ClaimedMobileUploadJob[] = []

  for (const serial of uniqueSerials) {
    const job = await db.transaction(async (transaction) => {
      const tx = transaction as DbConnection
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)

      const [bridge] = await tx
        .select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt })
        .from(workspaceBridges)
        .where(
          and(
            eq(workspaceBridges.id, scope.bridgeId),
            eq(workspaceBridges.workspaceId, scope.workspaceId),
          ),
        )
        .limit(1)
      if (!bridge || bridge.revokedAt || bridge.generation !== scope.generation) {
        throw new WorkspaceAccessError('Credential bridge tidak lagi berlaku')
      }

      const [device] = await tx
        .select()
        .from(workspaceDevices)
        .where(
          and(
            eq(workspaceDevices.workspaceId, scope.workspaceId),
            eq(workspaceDevices.bridgeId, scope.bridgeId),
            eq(workspaceDevices.serial, serial),
          ),
        )
        .limit(1)
      if (!device) return null

      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`device:${scope.workspaceId}:${device.id}`}))`,
      )

      const [freshDeviceRow] = await tx
        .select()
        .from(workspaceDevices)
        .where(
          and(
            eq(workspaceDevices.id, device.id),
            eq(workspaceDevices.workspaceId, scope.workspaceId),
          ),
        )
        .limit(1)
      if (!freshDeviceRow) return null
      let freshDevice = freshDeviceRow

      // Persist optional battery / storage / lockscreen telemetry reported by the Windows Connector.
      const telemetry = telemetryBySerial.get(serial)
      if (telemetry) {
        const nextBattery = telemetry.batteryPercent ?? freshDevice.batteryPercent
        const nextStorage = telemetry.freeStorageMb ?? freshDevice.freeStorageMb
        const nextLocked = telemetry.screenLocked ?? freshDevice.screenLocked
        const nextName =
          freshDevice.name === NEW_PHONE_NAME ? (telemetry.name ?? freshDevice.name) : freshDevice.name
        await tx
          .update(workspaceDevices)
          .set({
            name: nextName,
            batteryPercent: nextBattery,
            freeStorageMb: nextStorage,
            screenLocked: nextLocked,
            telemetryUpdatedAt: nowIso,
            lastSeenAt: nowIso,
          })
          .where(
            and(
              eq(workspaceDevices.id, freshDevice.id),
              eq(workspaceDevices.workspaceId, scope.workspaceId),
            ),
          )
        freshDevice = {
          ...freshDevice,
          name: nextName,
          batteryPercent: nextBattery,
          freeStorageMb: nextStorage,
          screenLocked: nextLocked,
          telemetryUpdatedAt: nowIso,
          lastSeenAt: nowIso,
        }
      }

      // Recover an expired mobile_upload or tiktok_cart lease after the grace window so one crashed job
      // never deadlocks subsequent scheduled posts on the same phone.
      const stuckJob = parseActiveMobileJob(freshDevice.activeJobId)
      if (stuckJob) {
        const expiryMs = Date.parse(freshDevice.leaseExpiresAt ?? '')
        if (Number.isFinite(expiryMs) && now >= expiryMs + MOBILE_UPLOAD_LEASE_GRACE_MS) {
          if (stuckJob.kind === 'content_upload') {
            const [stuckStage] = await tx
              .select()
              .from(autoScheduleStages)
              .where(eq(autoScheduleStages.id, stuckJob.id))
              .limit(1)
            if (stuckStage && stuckStage.status === 'progress' && stuckStage.submissionSnapshot?.execution) {
              const wasRunning = stuckStage.submissionSnapshot.execution.state === 'running'
              const nextStatus = wasRunning ? 'unknown' : 'failed'
              const failureCode = wasRunning ? 'lease_expired_uncertain' : 'lease_expired_before_publish'
              const failureMessage = wasRunning
                ? 'Eksekusi HP melewati batas waktu sebelum konfirmasi selesai — periksa aplikasi di HP sebelum mengirim ulang'
                : 'Koneksi konektor terputus sebelum aplikasi dibuka — aman dijadwalkan ulang'
              const [stuckQueue] = await tx
                .select({
                  id: autoScheduleQueue.id,
                  contentId: autoScheduleQueue.contentId,
                  platform: autoScheduleQueue.platform,
                  username: accounts.username,
                  contentCode: contents.contentCode,
                })
                .from(autoScheduleQueue)
                .innerJoin(accounts, eq(accounts.id, autoScheduleQueue.accountId))
                .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
                .where(eq(autoScheduleQueue.id, stuckStage.queueId))
                .limit(1)
              await tx
                .update(autoScheduleStages)
                .set({
                  status: nextStatus,
                  failureCode,
                  failureMessage,
                  submissionSnapshot: { ...stuckStage.submissionSnapshot, execution: null },
                  updatedAt: nowIso,
                })
                .where(eq(autoScheduleStages.id, stuckStage.id))
              await tx.insert(publicationAttempts).values({
                id: nanoid(),
                queueId: stuckStage.queueId,
                kind: stuckStage.kind === 'comment' ? 'comment' : 'main',
                attemptNumber: stuckStage.attemptNumber,
                failureCode,
                failureMessage,
                failedAt: nowIso,
              })
              if (stuckQueue) {
                await syncRowStatus(tx, stuckQueue.id, stuckQueue.platform)
                await logMobileDeviceExecution(tx, {
                  workspaceId: scope.workspaceId,
                  deviceId: freshDevice.id,
                  deviceName: freshDevice.name,
                  slotNumber: stuckStage.submissionSnapshot.deviceSlotNumber ?? null,
                  jobKind: stuckStage.kind === 'comment' ? 'mobile_comment' : 'content_upload',
                  targetId: stuckStage.id,
                  contentId: stuckQueue.contentId,
                  contentCode: stuckQueue.contentCode,
                  platform: stuckQueue.platform,
                  accountUsername: stuckQueue.username,
                  scheduledAt: stuckStage.scheduledAt,
                  startedAt: stuckStage.submissionSnapshot.execution.claimedAt,
                  now,
                  outcome: wasRunning ? 'uncertain' : 'failed',
                  failureCode,
                  failureMessage,
                })
              }
            }
          } else {
            const [stuckCart] = await tx
              .select({
                job: tiktokCartJobs,
                username: accounts.username,
                contentCode: contents.contentCode,
              })
              .from(tiktokCartJobs)
              .innerJoin(accounts, eq(accounts.id, tiktokCartJobs.accountId))
              .innerJoin(contents, eq(contents.id, tiktokCartJobs.contentId))
              .where(eq(tiktokCartJobs.id, stuckJob.id))
              .limit(1)
            if (stuckCart && (stuckCart.job.status === 'scheduled' || stuckCart.job.status === 'running')) {
              const wasRunning = stuckCart.job.executionState === 'running'
              const nextStatus = wasRunning ? 'unknown' : 'failed'
              const failureCode = wasRunning ? 'lease_expired_uncertain' : 'lease_expired_before_publish'
              const failureMessage = wasRunning
                ? 'Pasang keranjang TikTok melewati batas waktu — cek postingan di HP sebelum menjadwalkan ulang'
                : 'Koneksi konektor terputus sebelum membuka TikTok — aman dijadwalkan ulang'
              await tx
                .update(tiktokCartJobs)
                .set({
                  status: nextStatus,
                  executionState: null,
                  claimHash: null,
                  fence: null,
                  leaseExpiresAt: null,
                  failureCode,
                  failureMessage,
                  updatedAt: nowIso,
                })
                .where(eq(tiktokCartJobs.id, stuckCart.job.id))
              await logMobileDeviceExecution(tx, {
                workspaceId: scope.workspaceId,
                deviceId: freshDevice.id,
                deviceName: freshDevice.name,
                slotNumber:
                  lookupDeviceSlot(slotMap, {
                    id: stuckCart.job.accountId,
                    platform: 'tiktok',
                    username: stuckCart.username,
                  })?.slotNumber ?? null,
                jobKind: 'tiktok_cart',
                targetId: stuckCart.job.id,
                contentId: stuckCart.job.contentId,
                contentCode: stuckCart.contentCode,
                platform: 'tiktok',
                accountUsername: stuckCart.username,
                scheduledAt: stuckCart.job.scheduledAt,
                startedAt: stuckCart.job.startedAt,
                now,
                outcome: wasRunning ? 'uncertain' : 'failed',
                failureCode,
                failureMessage,
              })
            }
          }
          await tx
            .update(workspaceDevices)
            .set({ activeJobId: null, leaseExpiresAt: null })
            .where(
              and(
                eq(workspaceDevices.id, freshDevice.id),
                eq(workspaceDevices.workspaceId, scope.workspaceId),
              ),
            )
          freshDevice = { ...freshDevice, activeJobId: null, leaseExpiresAt: null }
        }
      }

      // Enforce strictly serial per-HP execution (and never preempt non-upload device jobs).
      if (freshDevice.activeJobId !== null || freshDevice.state !== 'device') {
        return null
      }

      const activeDeviceEntries = await listActiveDeviceScheduleEntries(tx, freshDevice.id)

      const [stageCandidates, cartCandidates] = await Promise.all([
        tx
          .select({
            stageId: autoScheduleStages.id,
            stageKind: autoScheduleStages.kind,
            queueId: autoScheduleQueue.id,
            contentId: autoScheduleQueue.contentId,
            contentCode: contents.contentCode,
            platform: autoScheduleQueue.platform,
            accountId: autoScheduleQueue.accountId,
            queueCaption: autoScheduleQueue.caption,
            queuePublishedUrl: autoScheduleQueue.publishedUrl,
            queueUnggahanId: autoScheduleQueue.unggahanId,
            scheduledAt: autoScheduleStages.scheduledAt,
            attemptNumber: autoScheduleStages.attemptNumber,
            submissionSnapshot: autoScheduleStages.submissionSnapshot,
            username: accounts.username,
            groupName: accounts.groupName,
            accountArchivedAt: accounts.archivedAt,
            createdAt: autoScheduleStages.createdAt,
          })
          .from(autoScheduleStages)
          .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
          .innerJoin(accounts, eq(accounts.id, autoScheduleQueue.accountId))
          .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
          .where(
            and(
              eq(autoScheduleStages.providerId, 'mobile-mcp'),
              eq(autoScheduleStages.providerAccountId, freshDevice.id),
              inArray(autoScheduleStages.kind, ['main', 'comment']),
              eq(autoScheduleStages.status, 'progress'),
              isNotNull(autoScheduleStages.scheduledAt),
              lte(autoScheduleStages.scheduledAt, nowIso),
            ),
          )
          .orderBy(asc(autoScheduleStages.scheduledAt), asc(autoScheduleStages.createdAt))
          .limit(8),
        tx
          .select({
            jobId: tiktokCartJobs.id,
            unggahanId: tiktokCartJobs.unggahanId,
            contentId: tiktokCartJobs.contentId,
            contentCode: contents.contentCode,
            accountId: tiktokCartJobs.accountId,
            scheduledAt: tiktokCartJobs.scheduledAt,
            executionState: tiktokCartJobs.executionState,
            createdAt: tiktokCartJobs.createdAt,
            username: accounts.username,
            groupName: accounts.groupName,
            accountArchivedAt: accounts.archivedAt,
            tiktokCartStatus: accounts.tiktokCartStatus,
            linkUpload: unggahans.linkUpload,
          })
          .from(tiktokCartJobs)
          .innerJoin(accounts, eq(accounts.id, tiktokCartJobs.accountId))
          .innerJoin(contents, eq(contents.id, tiktokCartJobs.contentId))
          .innerJoin(unggahans, eq(unggahans.id, tiktokCartJobs.unggahanId))
          .where(
            and(
              eq(tiktokCartJobs.deviceId, freshDevice.id),
              eq(tiktokCartJobs.status, 'scheduled'),
              lte(tiktokCartJobs.scheduledAt, nowIso),
            ),
          )
          .orderBy(asc(tiktokCartJobs.scheduledAt), asc(tiktokCartJobs.createdAt))
          .limit(8),
      ])

      type DueCandidate =
        | { kind: 'content_upload'; scheduledAt: string; createdAt: string; data: (typeof stageCandidates)[number] }
        | { kind: 'tiktok_cart'; scheduledAt: string; createdAt: string; data: (typeof cartCandidates)[number] }

      const mergedCandidates: DueCandidate[] = [
        ...stageCandidates.map((data) => ({
          kind: 'content_upload' as const,
          scheduledAt: data.scheduledAt!,
          createdAt: data.createdAt,
          data,
        })),
        ...cartCandidates.map((data) => ({
          kind: 'tiktok_cart' as const,
          scheduledAt: data.scheduledAt,
          createdAt: data.createdAt,
          data,
        })),
      ].sort((a, b) => {
        const diff = Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt)
        if (diff !== 0) return diff
        return a.createdAt.localeCompare(b.createdAt)
      })

      for (const item of mergedCandidates) {
        if (item.kind === 'content_upload') {
          const candidate = item.data
          if (candidate.submissionSnapshot?.execution) continue
          const isCommentStage = candidate.stageKind === 'comment'
          const attemptKind = isCommentStage ? 'comment' : 'main'
          const execJobKind = isCommentStage ? ('mobile_comment' as const) : ('content_upload' as const)
          // `identity` is the handle the phone switches to; hour blocks belong to the group.
          const identity = normalizeUsername(candidate.username)
          const blockIdentity = accountIdentityKey(candidate)
          const slot = lookupDeviceSlot(slotMap, {
            id: candidate.accountId,
            platform: candidate.platform,
            username: candidate.username,
          })

          if (
            candidate.accountArchivedAt !== null ||
            !isMobileMcpPlatform(candidate.platform) ||
            !slot ||
            slot.deviceId !== freshDevice.id
          ) {
            const failureCode = 'target_unbound'
            const failureMessage = 'Akun sudah dilepas dari perangkat ini atau diarsipkan'
            await tx
              .update(autoScheduleStages)
              .set({
                status: 'failed',
                failureCode,
                failureMessage,
                updatedAt: nowIso,
              })
              .where(eq(autoScheduleStages.id, candidate.stageId))
            await tx.insert(publicationAttempts).values({
              id: nanoid(),
              queueId: candidate.queueId,
              kind: attemptKind,
              attemptNumber: candidate.attemptNumber,
              failureCode,
              failureMessage,
              failedAt: nowIso,
            })
            await syncRowStatus(tx, candidate.queueId, candidate.platform)
            continue
          }

          const missedMessage = checkMissedScheduleWindow(
            candidate.scheduledAt!,
            blockIdentity,
            activeDeviceEntries,
            now,
          )
          if (missedMessage) {
            const failureCode = 'missed_schedule_window'
            await tx
              .update(autoScheduleStages)
              .set({
                status: 'failed',
                failureCode,
                failureMessage: missedMessage,
                updatedAt: nowIso,
              })
              .where(eq(autoScheduleStages.id, candidate.stageId))
            await tx.insert(publicationAttempts).values({
              id: nanoid(),
              queueId: candidate.queueId,
              kind: attemptKind,
              attemptNumber: candidate.attemptNumber,
              failureCode,
              failureMessage: missedMessage,
              failedAt: nowIso,
            })
            await syncRowStatus(tx, candidate.queueId, candidate.platform)
            await logMobileDeviceExecution(tx, {
              workspaceId: scope.workspaceId,
              deviceId: freshDevice.id,
              deviceName: freshDevice.name,
              slotNumber: slot.slotNumber,
              jobKind: execJobKind,
              targetId: candidate.stageId,
              contentId: candidate.contentId,
              contentCode: candidate.contentCode,
              platform: candidate.platform,
              accountUsername: identity,
              scheduledAt: candidate.scheduledAt,
              startedAt: null,
              now,
              outcome: 'missed',
              failureCode,
              failureMessage: missedMessage,
            })
            continue
          }

          if (isCommentStage) {
            const [mainStageRow] = await tx
              .select({ resultUrl: autoScheduleStages.resultUrl })
              .from(autoScheduleStages)
              .where(
                and(
                  eq(autoScheduleStages.queueId, candidate.queueId),
                  eq(autoScheduleStages.kind, 'main'),
                ),
              )
              .limit(1)
            const [existingUploadRow] = await tx
              .select({ id: unggahans.id, linkUpload: unggahans.linkUpload })
              .from(unggahans)
              .where(
                and(
                  eq(unggahans.contentId, candidate.contentId),
                  eq(unggahans.platform, candidate.platform),
                ),
              )
              .limit(1)
            const targetPostUrl =
              mainStageRow?.resultUrl?.trim() ||
              candidate.queuePublishedUrl?.trim() ||
              existingUploadRow?.linkUpload?.trim() ||
              ''
            const commentBody = await resolveSelfCommentForContent(
              tx,
              candidate.contentId,
              candidate.submissionSnapshot?.reply,
            )

            if (!/^https?:\/\//i.test(targetPostUrl) || !commentBody) {
              const failureCode = !commentBody ? 'empty_comment' : 'missing_post_url'
              const failureMessage = !commentBody
                ? 'Teks komentar link affiliate kosong — isi materi komentar dulu'
                : 'Link postingan utama belum tersedia untuk dikomentari'
              await tx
                .update(autoScheduleStages)
                .set({
                  status: 'failed',
                  failureCode,
                  failureMessage,
                  updatedAt: nowIso,
                })
                .where(eq(autoScheduleStages.id, candidate.stageId))
              await tx.insert(publicationAttempts).values({
                id: nanoid(),
                queueId: candidate.queueId,
                kind: 'comment',
                attemptNumber: candidate.attemptNumber,
                failureCode,
                failureMessage,
                failedAt: nowIso,
              })
              await syncRowStatus(tx, candidate.queueId, candidate.platform)
              await logMobileDeviceExecution(tx, {
                workspaceId: scope.workspaceId,
                deviceId: freshDevice.id,
                deviceName: freshDevice.name,
                slotNumber: slot.slotNumber,
                jobKind: 'mobile_comment',
                targetId: candidate.stageId,
                contentId: candidate.contentId,
                contentCode: candidate.contentCode,
                platform: candidate.platform,
                accountUsername: identity,
                scheduledAt: candidate.scheduledAt,
                startedAt: null,
                now,
                outcome: 'failed',
                failureCode,
                failureMessage,
              })
              continue
            }

            const claimToken = randomBytes(32).toString('base64url')
            const fence = freshDevice.fence + 1
            const leaseExpiresAt = new Date(now + MOBILE_UPLOAD_LEASE_MS).toISOString()
            const execution: MobileExecutionState = {
              state: 'claimed',
              claimHash: sha256(claimToken),
              fence,
              bridgeId: scope.bridgeId,
              bridgeGeneration: scope.generation,
              deviceSerial: freshDevice.serial,
              claimedAt: nowIso,
              leaseExpiresAt,
              lastRenewedAt: nowIso,
            }
            const nextSnapshot: SubmissionSnapshot = {
              ...baseSnapshotForStage(candidate.submissionSnapshot, {
                caption: candidate.queueCaption,
                deviceId: freshDevice.id,
                slotNumber: slot.slotNumber,
                identityUsername: blockIdentity,
              }),
              reply: commentBody,
              execution,
            }

            // Atomic conditional claim guard prevents claiming a stage that was concurrently canceled.
            const claimedCommentStage = await tx
              .update(autoScheduleStages)
              .set({
                submissionSnapshot: nextSnapshot,
                updatedAt: nowIso,
              })
              .where(
                and(
                  eq(autoScheduleStages.id, candidate.stageId),
                  eq(autoScheduleStages.providerId, 'mobile-mcp'),
                  eq(autoScheduleStages.status, 'progress'),
                  sql`(${autoScheduleStages.submissionSnapshot} is null or ${autoScheduleStages.submissionSnapshot}->'execution' is null or ${autoScheduleStages.submissionSnapshot}->'execution' = 'null'::jsonb)`,
                ),
              )
              .returning()
            if (claimedCommentStage.length === 0) continue

            await tx
              .update(workspaceDevices)
              .set({
                activeJobId: activeJobTag(candidate.stageId),
                fence,
                leaseExpiresAt,
                lastSeenAt: nowIso,
              })
              .where(
                and(
                  eq(workspaceDevices.id, freshDevice.id),
                  eq(workspaceDevices.workspaceId, scope.workspaceId),
                ),
              )

            return {
              jobKind: 'mobile_comment',
              stageId: candidate.stageId,
              queueId: candidate.queueId,
              unggahanId: candidate.queueUnggahanId ?? existingUploadRow?.id ?? null,
              targetPostUrl,
              contentId: candidate.contentId,
              contentCode: candidate.contentCode,
              workspaceId: scope.workspaceId,
              deviceId: freshDevice.id,
              deviceName: freshDevice.name,
              deviceSerial: freshDevice.serial,
              slotNumber: slot.slotNumber,
              accountId: candidate.accountId,
              expectedUsername: identity,
              platform: candidate.platform,
              caption: '',
              commentText: commentBody,
              productNames: [],
              scheduledAt: candidate.scheduledAt!,
              claimToken,
              fence,
              leaseExpiresAt,
            } satisfies ClaimedMobileUploadJob
          }

          const bundledComment =
            // Instagram links in comments are not clickable, so its post is caption only (ADR-0094).
            candidate.platform === 'facebook'
              ? await resolveSelfCommentForContent(
                  tx,
                  candidate.contentId,
                  candidate.submissionSnapshot?.reply,
                )
              : ''

          const claimToken = randomBytes(32).toString('base64url')
          const fence = freshDevice.fence + 1
          const leaseExpiresAt = new Date(now + MOBILE_UPLOAD_LEASE_MS).toISOString()
          const execution: MobileExecutionState = {
            state: 'claimed',
            claimHash: sha256(claimToken),
            fence,
            bridgeId: scope.bridgeId,
            bridgeGeneration: scope.generation,
            deviceSerial: freshDevice.serial,
            claimedAt: nowIso,
            leaseExpiresAt,
            lastRenewedAt: nowIso,
          }
          const nextSnapshot: SubmissionSnapshot = {
            ...baseSnapshotForStage(candidate.submissionSnapshot, {
              caption: candidate.queueCaption,
              deviceId: freshDevice.id,
              slotNumber: slot.slotNumber,
              identityUsername: blockIdentity,
            }),
            ...(bundledComment ? { reply: bundledComment } : {}),
            execution,
          }

          // Atomic conditional claim guard prevents claiming a stage that was concurrently canceled.
          const claimedStage = await tx
            .update(autoScheduleStages)
            .set({
              submissionSnapshot: nextSnapshot,
              updatedAt: nowIso,
            })
            .where(
              and(
                eq(autoScheduleStages.id, candidate.stageId),
                eq(autoScheduleStages.providerId, 'mobile-mcp'),
                eq(autoScheduleStages.status, 'progress'),
                sql`(${autoScheduleStages.submissionSnapshot} is null or ${autoScheduleStages.submissionSnapshot}->'execution' is null or ${autoScheduleStages.submissionSnapshot}->'execution' = 'null'::jsonb)`,
              ),
            )
            .returning()
          if (claimedStage.length === 0) continue

          await tx
            .update(workspaceDevices)
            .set({
              activeJobId: activeJobTag(candidate.stageId),
              fence,
              leaseExpiresAt,
              lastSeenAt: nowIso,
            })
            .where(
              and(
                eq(workspaceDevices.id, freshDevice.id),
                eq(workspaceDevices.workspaceId, scope.workspaceId),
              ),
            )

          // TikTok always goes out organic; its cart follows through the cart queue (ADR-0080, ADR-0094).
          const featured = candidate.platform !== 'tiktok'
            ? await tx
                .select({ brand: contentProducts.brand, name: contentProducts.productName })
                .from(contentProducts)
                .where(eq(contentProducts.contentId, candidate.contentId))
                .orderBy(asc(contentProducts.position))
            : []

          return {
            jobKind: 'content_upload',
            stageId: candidate.stageId,
            queueId: candidate.queueId,
            contentId: candidate.contentId,
            contentCode: candidate.contentCode,
            workspaceId: scope.workspaceId,
            deviceId: freshDevice.id,
            deviceName: freshDevice.name,
            deviceSerial: freshDevice.serial,
            slotNumber: slot.slotNumber,
            accountId: candidate.accountId,
            expectedUsername: identity,
            platform: candidate.platform,
            caption: nextSnapshot.caption || candidate.queueCaption,
            ...(bundledComment ? { commentText: bundledComment } : {}),
            productNames: featured.map((entry) =>
              candidate.platform === 'shopee' ? shopeeSearchName(entry) : entry.name,
            ),
            scheduledAt: candidate.scheduledAt!,
            claimToken,
            fence,
            leaseExpiresAt,
          } satisfies ClaimedMobileUploadJob
        }

        // Delayed TikTok Cart Attachment Job
        const cartJob = item.data
        if (cartJob.executionState) continue
        const identity = normalizeUsername(cartJob.username)
        const blockIdentity = accountIdentityKey(cartJob)
        const slot = lookupDeviceSlot(slotMap, {
          id: cartJob.accountId,
          platform: 'tiktok',
          username: cartJob.username,
        })

        if (
          cartJob.accountArchivedAt !== null ||
          cartJob.tiktokCartStatus !== 'ready' ||
          !slot ||
          slot.deviceId !== freshDevice.id ||
          !/^https?:\/\//i.test(cartJob.linkUpload.trim())
        ) {
          const failureCode =
            cartJob.tiktokCartStatus !== 'ready' ? 'account_cart_not_ready' : 'target_unbound'
          const failureMessage =
            cartJob.tiktokCartStatus === 'not_ready'
              ? 'Akun berstatus Upload Saja (belum bisa keranjang) — ubah ke Bisa Keranjang di halaman Account jika sudah memenuhi syarat'
              : cartJob.tiktokCartStatus !== 'ready'
                ? 'Status akun tidak lagi Siap Keranjang — review ulang di halaman Account'
                : 'Akun sudah dilepas dari perangkat ini atau link postingan tidak valid'
          await tx
            .update(tiktokCartJobs)
            .set({
              status: 'failed',
              failureCode,
              failureMessage,
              updatedAt: nowIso,
            })
            .where(eq(tiktokCartJobs.id, cartJob.jobId))
          await logMobileDeviceExecution(tx, {
            workspaceId: scope.workspaceId,
            deviceId: freshDevice.id,
            deviceName: freshDevice.name,
            slotNumber: slot?.slotNumber ?? null,
            jobKind: 'tiktok_cart',
            targetId: cartJob.jobId,
            contentId: cartJob.contentId,
            contentCode: cartJob.contentCode,
            platform: 'tiktok',
            accountUsername: identity,
            scheduledAt: cartJob.scheduledAt,
            startedAt: null,
            now,
            outcome: 'failed',
            failureCode,
            failureMessage,
          })
          continue
        }

        const missedMessage = checkMissedScheduleWindow(
          cartJob.scheduledAt,
          blockIdentity,
          activeDeviceEntries,
          now,
        )
        if (missedMessage) {
          const failureCode = 'missed_schedule_window'
          await tx
            .update(tiktokCartJobs)
            .set({
              status: 'missed',
              failureCode,
              failureMessage: missedMessage,
              updatedAt: nowIso,
            })
            .where(eq(tiktokCartJobs.id, cartJob.jobId))
          await logMobileDeviceExecution(tx, {
            workspaceId: scope.workspaceId,
            deviceId: freshDevice.id,
            deviceName: freshDevice.name,
            slotNumber: slot.slotNumber,
            jobKind: 'tiktok_cart',
            targetId: cartJob.jobId,
            contentId: cartJob.contentId,
            contentCode: cartJob.contentCode,
            platform: 'tiktok',
            accountUsername: identity,
            scheduledAt: cartJob.scheduledAt,
            startedAt: null,
            now,
            outcome: 'missed',
            failureCode,
            failureMessage: missedMessage,
          })
          continue
        }

        const [marketedProducts, alreadyCarted] = await Promise.all([
          tx
            .select({ productId: products.id, productName: products.name })
            .from(unggahanProducts)
            .innerJoin(products, eq(products.id, unggahanProducts.productId))
            .where(eq(unggahanProducts.unggahanId, cartJob.unggahanId))
            .orderBy(asc(unggahanProducts.position)),
          tx
            .select({ productId: unggahanCartProducts.productId })
            .from(unggahanCartProducts)
            .where(eq(unggahanCartProducts.unggahanId, cartJob.unggahanId)),
        ])
        const cartedIds = new Set(alreadyCarted.map((row) => row.productId))
        const remainingProducts = marketedProducts.filter((p) => !cartedIds.has(p.productId))
        const targetProductNames =
          remainingProducts.length > 0
            ? remainingProducts.map((p) => p.productName)
            : marketedProducts.map((p) => p.productName)

        const claimToken = randomBytes(32).toString('base64url')
        const fence = freshDevice.fence + 1
        const leaseExpiresAt = new Date(now + MOBILE_UPLOAD_LEASE_MS).toISOString()

        // Atomic conditional claim guard prevents claiming a cart job that was concurrently canceled.
        const claimedCart = await tx
          .update(tiktokCartJobs)
          .set({
            status: 'running',
            claimHash: sha256(claimToken),
            fence,
            executionState: 'claimed',
            leaseExpiresAt,
            startedAt: nowIso,
            updatedAt: nowIso,
          })
          .where(
            and(
              eq(tiktokCartJobs.id, cartJob.jobId),
              eq(tiktokCartJobs.status, 'scheduled'),
              isNull(tiktokCartJobs.executionState),
            ),
          )
          .returning()
        if (claimedCart.length === 0) continue

        await tx
          .update(workspaceDevices)
          .set({
            activeJobId: activeCartJobTag(cartJob.jobId),
            fence,
            leaseExpiresAt,
            lastSeenAt: nowIso,
          })
          .where(
            and(
              eq(workspaceDevices.id, freshDevice.id),
              eq(workspaceDevices.workspaceId, scope.workspaceId),
            ),
          )

        return {
          jobKind: 'tiktok_cart',
          stageId: cartJob.jobId,
          queueId: cartJob.jobId,
          unggahanId: cartJob.unggahanId,
          targetPostUrl: cartJob.linkUpload,
          contentId: cartJob.contentId,
          contentCode: cartJob.contentCode,
          workspaceId: scope.workspaceId,
          deviceId: freshDevice.id,
          deviceName: freshDevice.name,
          deviceSerial: freshDevice.serial,
          slotNumber: slot.slotNumber,
          accountId: cartJob.accountId,
          expectedUsername: identity,
          platform: 'tiktok',
          caption: '',
          productNames: targetProductNames,
          scheduledAt: cartJob.scheduledAt,
          claimToken,
          fence,
          leaseExpiresAt,
        } satisfies ClaimedMobileUploadJob
      }

      return null
    })

    if (job) claimed.push(job)
  }

  return claimed
}

/** Verify active claim ownership, renew lease, and optionally transition `claimed` → `running`. */
export async function checkpointMobileUploadJob(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  input: {
    stageId: string
    deviceSerial: string
    fence: number
    claimToken: string
    phase: 'publishing' | 'renew'
  },
  now = Date.now(),
): Promise<{ ok: true; leaseExpiresAt: string }> {
  const nowIso = new Date(now).toISOString()

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)

    const [bridge] = await tx
      .select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt })
      .from(workspaceBridges)
      .where(
        and(
          eq(workspaceBridges.id, scope.bridgeId),
          eq(workspaceBridges.workspaceId, scope.workspaceId),
        ),
      )
      .limit(1)
    if (!bridge || bridge.revokedAt || bridge.generation !== scope.generation) {
      throw new WorkspaceAccessError('Credential bridge tidak lagi berlaku')
    }

    const [device] = await tx
      .select()
      .from(workspaceDevices)
      .where(
        and(
          eq(workspaceDevices.workspaceId, scope.workspaceId),
          eq(workspaceDevices.bridgeId, scope.bridgeId),
          eq(workspaceDevices.serial, input.deviceSerial),
        ),
      )
      .limit(1)
    if (!device) throw new WorkspaceNotFoundError('Perangkat HP tidak ditemukan pada bridge ini')

    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`device:${scope.workspaceId}:${device.id}`}))`,
    )
    const [freshDevice] = await tx
      .select()
      .from(workspaceDevices)
      .where(
        and(
          eq(workspaceDevices.id, device.id),
          eq(workspaceDevices.workspaceId, scope.workspaceId),
        ),
      )
      .limit(1)
    if (!freshDevice) {
      throw new WorkspaceConflictError('Claim job HP tidak lagi berlaku')
    }

    if (freshDevice.activeJobId === activeCartJobTag(input.stageId)) {
      const [cartJob] = await tx
        .select()
        .from(tiktokCartJobs)
        .where(eq(tiktokCartJobs.id, input.stageId))
        .limit(1)
      if (
        !cartJob ||
        (cartJob.status !== 'scheduled' && cartJob.status !== 'running') ||
        !cartJob.executionState ||
        freshDevice.fence !== input.fence ||
        cartJob.fence !== input.fence ||
        cartJob.claimHash !== sha256(input.claimToken) ||
        !freshDevice.leaseExpiresAt ||
        !Number.isFinite(Date.parse(freshDevice.leaseExpiresAt)) ||
        now >= Date.parse(freshDevice.leaseExpiresAt)
      ) {
        throw new WorkspaceConflictError('Claim job keranjang HP tidak lagi berlaku')
      }

      const leaseExpiresAt = new Date(now + MOBILE_UPLOAD_LEASE_MS).toISOString()
      await tx
        .update(workspaceDevices)
        .set({ leaseExpiresAt, lastSeenAt: nowIso })
        .where(
          and(
            eq(workspaceDevices.id, freshDevice.id),
            eq(workspaceDevices.workspaceId, scope.workspaceId),
          ),
        )
      await tx
        .update(tiktokCartJobs)
        .set({
          status: 'running',
          executionState: input.phase === 'publishing' ? 'running' : cartJob.executionState,
          leaseExpiresAt,
          updatedAt: nowIso,
        })
        .where(eq(tiktokCartJobs.id, cartJob.id))

      return { ok: true as const, leaseExpiresAt }
    }

    const [stage] = await tx
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.id, input.stageId))
      .limit(1)

    const execution = stage?.submissionSnapshot?.execution
    if (
      !stage ||
      stage.status !== 'progress' ||
      !execution ||
      freshDevice.activeJobId !== activeJobTag(input.stageId) ||
      freshDevice.fence !== input.fence ||
      execution.fence !== input.fence ||
      execution.claimHash !== sha256(input.claimToken) ||
      !freshDevice.leaseExpiresAt ||
      !Number.isFinite(Date.parse(freshDevice.leaseExpiresAt)) ||
      now >= Date.parse(freshDevice.leaseExpiresAt)
    ) {
      throw new WorkspaceConflictError('Claim job HP tidak lagi berlaku')
    }

    const leaseExpiresAt = new Date(now + MOBILE_UPLOAD_LEASE_MS).toISOString()
    const nextExecution: MobileExecutionState = {
      ...execution,
      state: input.phase === 'publishing' ? 'running' : execution.state,
      leaseExpiresAt,
      lastRenewedAt: nowIso,
    }

    await tx
      .update(workspaceDevices)
      .set({ leaseExpiresAt, lastSeenAt: nowIso })
      .where(
        and(
          eq(workspaceDevices.id, freshDevice.id),
          eq(workspaceDevices.workspaceId, scope.workspaceId),
        ),
      )
    await tx
      .update(autoScheduleStages)
      .set({
        submissionSnapshot: { ...stage.submissionSnapshot!, execution: nextExecution },
        updatedAt: nowIso,
      })
      .where(eq(autoScheduleStages.id, stage.id))

    return { ok: true as const, leaseExpiresAt }
  })
}

/** The upload a connector is holding right now, or null when a stored flow cannot serve it. */
async function resolveClaimedUpload(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  input: { stageId: string; deviceSerial: string; claimToken: string },
) {
  const [claimed] = await db
    .select({
      deviceId: workspaceDevices.id,
      generation: workspaceBridges.generation,
      snapshot: autoScheduleStages.submissionSnapshot,
      kind: autoScheduleStages.kind,
      platform: autoScheduleQueue.platform,
      contentId: autoScheduleQueue.contentId,
      accountId: autoScheduleQueue.accountId,
      jenis: contents.jenis,
    })
    .from(autoScheduleStages)
    .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
    .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
    .innerJoin(
      workspaceDevices,
      and(
        eq(workspaceDevices.workspaceId, scope.workspaceId),
        eq(workspaceDevices.bridgeId, scope.bridgeId),
        eq(workspaceDevices.serial, input.deviceSerial),
        eq(workspaceDevices.activeJobId, activeJobTag(input.stageId)),
      ),
    )
    .innerJoin(
      workspaceBridges,
      and(eq(workspaceBridges.id, scope.bridgeId), isNull(workspaceBridges.revokedAt)),
    )
    .where(and(eq(autoScheduleStages.id, input.stageId), eq(autoScheduleStages.status, 'progress')))
    .limit(1)
  if (
    !claimed ||
    claimed.generation !== scope.generation ||
    claimed.snapshot?.execution?.claimHash !== sha256(input.claimToken)
  ) {
    throw new WorkspaceConflictError('Claim job HP tidak lagi berlaku')
  }
  const { deviceId, platform, contentId, accountId } = claimed
  if (claimed.kind !== 'main') return null
  const kind = uploadKindFor((await contentMediaKeys(db, contentId)).map(mediaKindFor))
  if (!kind || !isMobileFlowTarget(platform, kind)) return null
  return { workspaceId: scope.workspaceId, deviceId, platform, kind, contentId, accountId }
}

/** Finalize a claimed Mobile MCP job (`published` creating/updating `Unggahan`, `failed`, or `uncertain`) and release the device lease. */
export async function completeMobileUploadJob(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  input: {
    stageId: string
    deviceSerial: string
    fence: number
    claimToken: string
    outcome: 'published' | 'failed' | 'uncertain'
    publishedUrl?: string
    publishedAt?: string
    failureCode?: string
    failureMessage?: string
    failureScreenshotBase64?: string
    failureScreenshotMimeType?: 'image/png' | 'image/jpeg' | 'image/webp'
    cartAttached?: boolean
    commentOutcome?: MobileCommentOutcome
  },
  now = Date.now(),
  storageDeps?: {
    storageReady?: () => boolean
    storeScreenshot?: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>
    deleteScreenshot?: (key: string) => Promise<void>
  },
): Promise<{
  ok: true
  status: 'completed' | 'failed' | 'unknown'
  unggahanId: string | null
  failureScreenshotKey: string | null
}> {
  const nowIso = new Date(now).toISOString()

  const needsFailureScreenshot = Boolean(
    input.outcome !== 'published' && input.failureScreenshotBase64,
  )
  const needsCommentScreenshot = Boolean(
    input.outcome === 'published' &&
      input.commentOutcome &&
      input.commentOutcome.status !== 'posted' &&
      input.commentOutcome.failureScreenshotBase64,
  )

  // Verify bridge credential, device ownership, and active claim fence/token BEFORE decoding or
  // uploading failure screenshots (up to 2x5 MB) to R2 so invalid/revoked callers cannot amplify
  // storage writes. The locked transaction below re-checks all invariants authoritatively.
  let allowCommentScreenshot = needsCommentScreenshot
  if (needsFailureScreenshot || needsCommentScreenshot) {
    const [preBridge] = await db
      .select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt })
      .from(workspaceBridges)
      .where(
        and(
          eq(workspaceBridges.id, scope.bridgeId),
          eq(workspaceBridges.workspaceId, scope.workspaceId),
        ),
      )
      .limit(1)
    if (!preBridge || preBridge.revokedAt || preBridge.generation !== scope.generation) {
      throw new WorkspaceAccessError('Credential bridge tidak lagi berlaku')
    }

    const [preDevice] = await db
      .select({
        id: workspaceDevices.id,
        activeJobId: workspaceDevices.activeJobId,
        fence: workspaceDevices.fence,
      })
      .from(workspaceDevices)
      .where(
        and(
          eq(workspaceDevices.workspaceId, scope.workspaceId),
          eq(workspaceDevices.bridgeId, scope.bridgeId),
          eq(workspaceDevices.serial, input.deviceSerial),
        ),
      )
      .limit(1)
    if (!preDevice) {
      throw new WorkspaceNotFoundError('Perangkat HP tidak ditemukan pada bridge ini')
    }

    const expectedClaimHash = sha256(input.claimToken)
    if (preDevice.activeJobId === activeCartJobTag(input.stageId)) {
      allowCommentScreenshot = false
      const [preCart] = await db
        .select({
          status: tiktokCartJobs.status,
          executionState: tiktokCartJobs.executionState,
          fence: tiktokCartJobs.fence,
          claimHash: tiktokCartJobs.claimHash,
        })
        .from(tiktokCartJobs)
        .where(eq(tiktokCartJobs.id, input.stageId))
        .limit(1)
      if (!preCart) {
        throw new WorkspaceNotFoundError('Job pasang keranjang TikTok tidak ditemukan')
      }
      if (
        (preCart.status !== 'scheduled' && preCart.status !== 'running') ||
        !preCart.executionState ||
        preDevice.fence !== input.fence ||
        preCart.fence !== input.fence ||
        preCart.claimHash !== expectedClaimHash
      ) {
        throw new WorkspaceConflictError('Claim job keranjang HP tidak lagi berlaku')
      }
    } else {
      const [preStage] = await db
        .select({
          kind: autoScheduleStages.kind,
          status: autoScheduleStages.status,
          submissionSnapshot: autoScheduleStages.submissionSnapshot,
        })
        .from(autoScheduleStages)
        .where(eq(autoScheduleStages.id, input.stageId))
        .limit(1)
      if (!preStage) {
        throw new WorkspaceNotFoundError('Stage job HP tidak ditemukan')
      }
      const preExecution = preStage.submissionSnapshot?.execution
      if (
        preStage.status !== 'progress' ||
        !preExecution ||
        preDevice.activeJobId !== activeJobTag(input.stageId) ||
        preDevice.fence !== input.fence ||
        preExecution.fence !== input.fence ||
        preExecution.claimHash !== expectedClaimHash
      ) {
        throw new WorkspaceConflictError('Claim job HP tidak lagi berlaku')
      }
      if (preStage.kind !== 'main') {
        allowCommentScreenshot = false
      }
    }
  }

  // Validate and persist optional failure screenshot outside DB advisory locks so storage I/O never stalls Postgres.
  const uploadedKeys: string[] = []
  let uploadedScreenshotKey: string | null = null
  if (needsFailureScreenshot && input.failureScreenshotBase64) {
    const decoded = decodeFailureScreenshot(input.failureScreenshotBase64)
    const isReady = storageDeps?.storageReady ?? objectStorageConfigured
    if (isReady()) {
      const key = privateMobileScreenshotObjectKey(nanoid(), decoded.ext)
      const store = storageDeps?.storeScreenshot ?? uploadPhoto
      try {
        await store(key, decoded.bytes, decoded.contentType)
        uploadedScreenshotKey = key
        uploadedKeys.push(key)
      } catch (error) {
        console.warn('Gagal menyimpan screenshot kegagalan HP ke object storage:', error)
      }
    }
  }

  let uploadedCommentScreenshotKey: string | null = null
  if (allowCommentScreenshot && input.commentOutcome?.failureScreenshotBase64) {
    const decoded = decodeFailureScreenshot(input.commentOutcome.failureScreenshotBase64)
    const isReady = storageDeps?.storageReady ?? objectStorageConfigured
    if (isReady()) {
      const key = privateMobileScreenshotObjectKey(nanoid(), decoded.ext)
      const store = storageDeps?.storeScreenshot ?? uploadPhoto
      try {
        await store(key, decoded.bytes, decoded.contentType)
        uploadedCommentScreenshotKey = key
        uploadedKeys.push(key)
      } catch (error) {
        console.warn('Gagal menyimpan screenshot kegagalan komentar HP ke object storage:', error)
      }
    }
  }

  const cleanupUploadedKeys = async () => {
    if (uploadedKeys.length === 0) return
    const remove =
      storageDeps?.deleteScreenshot ??
      (storageDeps?.storeScreenshot ? null : deleteStorageObject)
    if (!remove) return
    await Promise.allSettled(
      uploadedKeys.map((key) =>
        remove(key).catch((cleanupError) => {
          console.warn('Gagal menghapus screenshot kegagalan HP yatim dari object storage:', key, cleanupError)
        }),
      ),
    )
  }

  try {
    return await db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)

    const [bridge] = await tx
      .select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt })
      .from(workspaceBridges)
      .where(
        and(
          eq(workspaceBridges.id, scope.bridgeId),
          eq(workspaceBridges.workspaceId, scope.workspaceId),
        ),
      )
      .limit(1)
    if (!bridge || bridge.revokedAt || bridge.generation !== scope.generation) {
      throw new WorkspaceAccessError('Credential bridge tidak lagi berlaku')
    }

    const [device] = await tx
      .select()
      .from(workspaceDevices)
      .where(
        and(
          eq(workspaceDevices.workspaceId, scope.workspaceId),
          eq(workspaceDevices.bridgeId, scope.bridgeId),
          eq(workspaceDevices.serial, input.deviceSerial),
        ),
      )
      .limit(1)
    if (!device) throw new WorkspaceNotFoundError('Perangkat HP tidak ditemukan pada bridge ini')

    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`device:${scope.workspaceId}:${device.id}`}))`,
    )
    const [freshDevice] = await tx
      .select()
      .from(workspaceDevices)
      .where(
        and(
          eq(workspaceDevices.id, device.id),
          eq(workspaceDevices.workspaceId, scope.workspaceId),
        ),
      )
      .limit(1)
    if (!freshDevice) throw new WorkspaceNotFoundError('Perangkat HP tidak ditemukan')

    if (freshDevice.activeJobId === activeCartJobTag(input.stageId)) {
      const [cartRow] = await tx
        .select({
          job: tiktokCartJobs,
          username: accounts.username,
          contentCode: contents.contentCode,
          linkUpload: unggahans.linkUpload,
        })
        .from(tiktokCartJobs)
        .innerJoin(accounts, eq(accounts.id, tiktokCartJobs.accountId))
        .innerJoin(contents, eq(contents.id, tiktokCartJobs.contentId))
        .innerJoin(unggahans, eq(unggahans.id, tiktokCartJobs.unggahanId))
        .where(eq(tiktokCartJobs.id, input.stageId))
        .limit(1)
      if (!cartRow) throw new WorkspaceNotFoundError('Job pasang keranjang TikTok tidak ditemukan')
      const cartJob = cartRow.job
      if (
        (cartJob.status !== 'scheduled' && cartJob.status !== 'running') ||
        !cartJob.executionState ||
        freshDevice.fence !== input.fence ||
        cartJob.fence !== input.fence ||
        cartJob.claimHash !== sha256(input.claimToken)
      ) {
        throw new WorkspaceConflictError('Claim job keranjang HP tidak lagi berlaku')
      }

      const slotMap = await getAccountDeviceSlotMap(tx, scope.workspaceId)
      const slotNumber =
        lookupDeviceSlot(slotMap, {
          id: cartJob.accountId,
          platform: 'tiktok',
          username: cartRow.username,
        })?.slotNumber ?? null

      if (input.outcome === 'published') {
        const rawProvidedUrl = input.publishedUrl?.trim() ?? ''
        let normalizedResultUrl: string | null
        if (rawProvidedUrl.length > 0) {
          normalizedResultUrl = normalizePostUrl(rawProvidedUrl)
          if (!normalizedResultUrl) {
            throw new WorkspaceInputError('URL hasil keranjang TikTok wajib valid')
          }
          const detected = detectPlatformByMarker(normalizedResultUrl)
          if (detected !== null && detected !== 'tiktok') {
            throw new WorkspaceInputError('URL hasil keranjang tidak cocok dengan platform TikTok')
          }
        } else {
          normalizedResultUrl = normalizePostUrl(cartRow.linkUpload)
        }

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
        const toInsert = marketed.filter((m) => !alreadySet.has(m.productId))
        if (toInsert.length > 0) {
          await tx.insert(unggahanCartProducts).values(
            toInsert.map((m) => ({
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

        await tx
          .update(workspaceDevices)
          .set({ activeJobId: null, leaseExpiresAt: null, lastSeenAt: nowIso })
          .where(
            and(
              eq(workspaceDevices.id, freshDevice.id),
              eq(workspaceDevices.workspaceId, scope.workspaceId),
            ),
          )

        await logMobileDeviceExecution(tx, {
          workspaceId: scope.workspaceId,
          deviceId: freshDevice.id,
          deviceName: freshDevice.name,
          slotNumber,
          jobKind: 'tiktok_cart',
          targetId: cartJob.id,
          contentId: cartJob.contentId,
          contentCode: cartRow.contentCode,
          platform: 'tiktok',
          accountUsername: cartRow.username,
          scheduledAt: cartJob.scheduledAt,
          startedAt: cartJob.startedAt,
          now,
          outcome: 'cart_attached',
          resultUrl: normalizedResultUrl,
        })
        await recordPassiveDeviceAccountHealth(tx, {
          workspaceId: scope.workspaceId,
          deviceId: freshDevice.id,
          accountId: cartJob.accountId,
          accountUsername: cartRow.username,
          platform: 'tiktok',
          outcome: 'published',
          nowIso,
        })

        return {
          ok: true as const,
          status: 'completed' as const,
          unggahanId: cartJob.unggahanId,
          failureScreenshotKey: null,
        }
      }

      const nextStatus = input.outcome === 'uncertain' ? 'unknown' : 'failed'
      const failureCode =
        input.failureCode?.trim() ||
        (input.outcome === 'uncertain' ? 'cart_attach_uncertain' : 'cart_attach_failed')
      const failureMessage =
        input.failureMessage?.trim() ||
        (input.outcome === 'uncertain'
          ? 'Hasil pasang keranjang belum pasti — cek postingan TikTok di HP'
          : 'Gagal memasang keranjang kuning pada postingan TikTok di HP')
      const screenshotKey = uploadedScreenshotKey ?? cartJob.failureScreenshotKey ?? null

      await tx
        .update(tiktokCartJobs)
        .set({
          status: nextStatus,
          executionState: null,
          claimHash: null,
          fence: null,
          leaseExpiresAt: null,
          failureCode,
          failureMessage,
          failureScreenshotKey: screenshotKey,
          updatedAt: nowIso,
        })
        .where(eq(tiktokCartJobs.id, cartJob.id))

      await tx
        .update(workspaceDevices)
        .set({ activeJobId: null, leaseExpiresAt: null, lastSeenAt: nowIso })
        .where(
          and(
            eq(workspaceDevices.id, freshDevice.id),
            eq(workspaceDevices.workspaceId, scope.workspaceId),
          ),
        )

      await logMobileDeviceExecution(tx, {
        workspaceId: scope.workspaceId,
        deviceId: freshDevice.id,
        deviceName: freshDevice.name,
        slotNumber,
        jobKind: 'tiktok_cart',
        targetId: cartJob.id,
        contentId: cartJob.contentId,
        contentCode: cartRow.contentCode,
        platform: 'tiktok',
        accountUsername: cartRow.username,
        scheduledAt: cartJob.scheduledAt,
        startedAt: cartJob.startedAt,
        now,
        outcome: input.outcome === 'uncertain' ? 'uncertain' : 'failed',
        failureCode,
        failureMessage,
        failureScreenshotKey: screenshotKey,
      })
      await recordPassiveDeviceAccountHealth(tx, {
        workspaceId: scope.workspaceId,
        deviceId: freshDevice.id,
        accountId: cartJob.accountId,
        accountUsername: cartRow.username,
        platform: 'tiktok',
        outcome: input.outcome,
        failureCode,
        failureMessage,
        nowIso,
      })

      return {
        ok: true as const,
        status: nextStatus,
        unggahanId: cartJob.unggahanId,
        failureScreenshotKey: screenshotKey,
      }
    }

    const [stage] = await tx
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.id, input.stageId))
      .limit(1)
    if (!stage) throw new WorkspaceNotFoundError('Stage job HP tidak ditemukan')

    const execution = stage.submissionSnapshot?.execution
    if (
      stage.status !== 'progress' ||
      !execution ||
      freshDevice.activeJobId !== activeJobTag(input.stageId) ||
      freshDevice.fence !== input.fence ||
      execution.fence !== input.fence ||
      execution.claimHash !== sha256(input.claimToken)
    ) {
      throw new WorkspaceConflictError('Claim job HP tidak lagi berlaku')
    }

    const row = await getQueueRow(tx, stage.queueId)
    if (!row) throw new WorkspaceNotFoundError('Baris antrean tidak ditemukan')
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${row.id}))`)

    // The snapshot's `identityUsername` may be a group label; session health and
    // execution logs must carry the handle that was actually used on the phone.
    const [account] = await tx
      .select({ username: accounts.username })
      .from(accounts)
      .where(eq(accounts.id, row.accountId))
      .limit(1)
    const accountHandle = account?.username ?? ''

    const nextSnapshot: SubmissionSnapshot = {
      ...stage.submissionSnapshot!,
      execution: null,
      lastFailureScreenshotKey:
        input.outcome === 'published'
          ? null
          : uploadedScreenshotKey ?? stage.submissionSnapshot?.lastFailureScreenshotKey ?? null,
    }

    if (stage.kind === 'comment') {
      const [contentMeta] = await tx
        .select({ contentCode: contents.contentCode })
        .from(contents)
        .where(eq(contents.id, row.contentId))
        .limit(1)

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

      if (input.outcome === 'published') {
        const normalizedUrl =
          normalizePostUrl(input.publishedUrl ?? '') ?? normalizePostUrl(row.publishedUrl ?? '')
        if (!normalizedUrl) {
          throw new WorkspaceInputError('URL hasil komentar wajib valid')
        }
        const detected = detectPlatformByMarker(normalizedUrl)
        if (detected !== null && detected !== row.platform) {
          throw new WorkspaceInputError('URL hasil komentar tidak cocok dengan platform tujuan')
        }
        const parsedAt = input.publishedAt ? Date.parse(input.publishedAt) : NaN
        const commentedAtIso = Number.isFinite(parsedAt) ? new Date(parsedAt).toISOString() : nowIso
        const postedComment = nextSnapshot.reply?.trim() || null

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
            resultAt: commentedAtIso,
            timePrecision: 'instant',
            failureCode: null,
            failureMessage: null,
            submissionSnapshot: nextSnapshot,
            updatedAt: nowIso,
          })
          .where(eq(autoScheduleStages.id, stage.id))

        await tx
          .update(workspaceDevices)
          .set({ activeJobId: null, leaseExpiresAt: null, lastSeenAt: nowIso })
          .where(
            and(
              eq(workspaceDevices.id, freshDevice.id),
              eq(workspaceDevices.workspaceId, scope.workspaceId),
            ),
          )

        await syncRowStatus(tx, row.id, row.platform)
        await logMobileDeviceExecution(tx, {
          workspaceId: scope.workspaceId,
          deviceId: freshDevice.id,
          deviceName: freshDevice.name,
          slotNumber: nextSnapshot.deviceSlotNumber ?? null,
          jobKind: 'mobile_comment',
          targetId: stage.id,
          contentId: row.contentId,
          contentCode: contentMeta?.contentCode ?? null,
          platform: row.platform,
          accountUsername: accountHandle,
          scheduledAt: stage.scheduledAt,
          startedAt: execution.claimedAt,
          now,
          outcome: 'comment_posted',
          resultUrl: normalizedUrl,
        })
        await recordPassiveDeviceAccountHealth(tx, {
          workspaceId: scope.workspaceId,
          deviceId: freshDevice.id,
          accountId: row.accountId,
          accountUsername: accountHandle,
          platform: row.platform,
          outcome: 'published',
          nowIso,
        })
        return {
          ok: true as const,
          status: 'completed' as const,
          unggahanId: existingUnggahanId,
          failureScreenshotKey: null,
        }
      }

      const nextStatus = input.outcome === 'uncertain' ? 'unknown' : 'failed'
      const failureCode =
        input.failureCode?.trim() ||
        (input.outcome === 'uncertain' ? 'comment_outcome_uncertain' : 'comment_failed')
      const failureMessage =
        input.failureMessage?.trim() ||
        (input.outcome === 'uncertain'
          ? 'Hasil komentar otomatis belum pasti — cek kolom komentar di HP sebelum kirim ulang'
          : 'Gagal mengirim komentar otomatis di HP')

      await tx
        .update(autoScheduleStages)
        .set({
          status: nextStatus,
          failureCode,
          failureMessage,
          submissionSnapshot: nextSnapshot,
          updatedAt: nowIso,
        })
        .where(eq(autoScheduleStages.id, stage.id))

      await tx.insert(publicationAttempts).values({
        id: nanoid(),
        queueId: row.id,
        kind: 'comment',
        attemptNumber: stage.attemptNumber,
        failureCode,
        failureMessage,
        failedAt: nowIso,
      })

      await tx
        .update(workspaceDevices)
        .set({ activeJobId: null, leaseExpiresAt: null, lastSeenAt: nowIso })
        .where(
          and(
            eq(workspaceDevices.id, freshDevice.id),
            eq(workspaceDevices.workspaceId, scope.workspaceId),
          ),
        )

      await syncRowStatus(tx, row.id, row.platform)
      await logMobileDeviceExecution(tx, {
        workspaceId: scope.workspaceId,
        deviceId: freshDevice.id,
        deviceName: freshDevice.name,
        slotNumber: nextSnapshot.deviceSlotNumber ?? null,
        jobKind: 'mobile_comment',
        targetId: stage.id,
        contentId: row.contentId,
        contentCode: contentMeta?.contentCode ?? null,
        platform: row.platform,
        accountUsername: accountHandle,
        scheduledAt: stage.scheduledAt,
        startedAt: execution.claimedAt,
        now,
        outcome: input.outcome === 'uncertain' ? 'uncertain' : 'failed',
        failureCode,
        failureMessage,
        failureScreenshotKey: nextSnapshot.lastFailureScreenshotKey ?? null,
      })
      await recordPassiveDeviceAccountHealth(tx, {
        workspaceId: scope.workspaceId,
        deviceId: freshDevice.id,
        accountId: row.accountId,
        accountUsername: accountHandle,
        platform: row.platform,
        outcome: input.outcome,
        failureCode,
        failureMessage,
        nowIso,
      })
      return {
        ok: true as const,
        status: nextStatus,
        unggahanId: existingUnggahanId,
        failureScreenshotKey: nextSnapshot.lastFailureScreenshotKey ?? null,
      }
    }

    if (input.outcome === 'published') {
      const normalizedUrl = normalizePostUrl(input.publishedUrl ?? '')
      if (!normalizedUrl) {
        throw new WorkspaceInputError('URL hasil unggahan wajib valid')
      }
      const detected = detectPlatformByMarker(normalizedUrl)
      if (detected !== null && detected !== row.platform) {
        throw new WorkspaceInputError('URL hasil unggahan tidak cocok dengan platform tujuan')
      }
      const parsedAt = input.publishedAt ? Date.parse(input.publishedAt) : NaN
      const publishedAtIso = Number.isFinite(parsedAt) ? new Date(parsedAt).toISOString() : nowIso
      const postedCaption = nextSnapshot.caption || row.caption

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

      const tikTokCartConfirmed = row.platform === 'tiktok' && input.cartAttached === true
      const confirmCartOnPublish = row.platform === 'shopee' || tikTokCartConfirmed

      let unggahanId: string
      if (existingUnggahanId) {
        unggahanId = existingUnggahanId
        await updateUnggahan(tx, unggahanId, {
          linkUpload: normalizedUrl,
          uploadedAt: publishedAtIso,
          caption: postedCaption,
          method: 'auto',
          ...(confirmCartOnPublish ? { cartConfirmed: true } : {}),
        })
      } else {
        unggahanId = await createUnggahan(tx, {
          contentId: row.contentId,
          platform: row.platform,
          socialAccountId: row.accountId,
          linkUpload: normalizedUrl,
          uploadedAt: publishedAtIso,
          caption: postedCaption,
          productIds: row.productIds,
          method: 'auto',
          ...(confirmCartOnPublish ? { cartConfirmed: true } : {}),
        })
      }

      if (tikTokCartConfirmed) {
        const [marketed, existingCart] = await Promise.all([
          tx
            .select({ productId: unggahanProducts.productId })
            .from(unggahanProducts)
            .where(eq(unggahanProducts.unggahanId, unggahanId)),
          tx
            .select({ productId: unggahanCartProducts.productId })
            .from(unggahanCartProducts)
            .where(eq(unggahanCartProducts.unggahanId, unggahanId)),
        ])
        const alreadySet = new Set(existingCart.map((c) => c.productId))
        const toInsert = marketed.filter((m) => !alreadySet.has(m.productId))
        if (toInsert.length > 0) {
          await tx.insert(unggahanCartProducts).values(
            toInsert.map((m) => ({
              id: nanoid(),
              unggahanId,
              productId: m.productId,
            })),
          )
        }
      }

      await tx
        .update(unggahans)
        .set({
          providerId: 'mobile-mcp',
          providerPostId: stage.externalId ?? null,
          providerAccountId: freshDevice.id,
          providerOrganizationId: null,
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
          resultAt: publishedAtIso,
          timePrecision: 'instant',
          failureCode: null,
          failureMessage: null,
          submissionSnapshot: nextSnapshot,
          ...(confirmCartOnPublish ? { cartConfirmed: true } : {}),
          updatedAt: nowIso,
        })
        .where(eq(autoScheduleStages.id, stage.id))

      await tx
        .update(workspaceDevices)
        .set({ activeJobId: null, leaseExpiresAt: null, lastSeenAt: nowIso })
        .where(
          and(
            eq(workspaceDevices.id, freshDevice.id),
            eq(workspaceDevices.workspaceId, scope.workspaceId),
          ),
        )

      const [contentMeta] = await tx
        .select({ contentCode: contents.contentCode })
        .from(contents)
        .where(eq(contents.id, row.contentId))
        .limit(1)

      if (input.commentOutcome && (row.platform === 'facebook' || row.platform === 'instagram')) {
        const postedComment = nextSnapshot.reply?.trim() || null
        const [existingCommentStage] = await tx
          .select()
          .from(autoScheduleStages)
          .where(
            and(
              eq(autoScheduleStages.queueId, row.id),
              eq(autoScheduleStages.kind, 'comment'),
            ),
          )
          .limit(1)

        if (input.commentOutcome.status === 'posted') {
          const parsedCommentAt = input.commentOutcome.commentedAt
            ? Date.parse(input.commentOutcome.commentedAt)
            : NaN
          const commentAtIso = Number.isFinite(parsedCommentAt)
            ? new Date(parsedCommentAt).toISOString()
            : nowIso
          const commentUrl =
            normalizePostUrl(input.commentOutcome.commentUrl ?? '') ?? normalizedUrl

          if (postedComment) {
            await tx
              .update(unggahans)
              .set({ commentText: postedComment })
              .where(eq(unggahans.id, unggahanId))
          }

          let commentStageId = existingCommentStage?.id ?? stage.id
          if (existingCommentStage) {
            await tx
              .update(autoScheduleStages)
              .set({
                status: 'completed',
                method: 'auto',
                providerId: 'mobile-mcp',
                providerAccountId: freshDevice.id,
                resultUrl: commentUrl,
                resultAt: commentAtIso,
                timePrecision: 'instant',
                failureCode: null,
                failureMessage: null,
                submissionSnapshot: { ...nextSnapshot, execution: null, lastFailureScreenshotKey: null },
                updatedAt: nowIso,
              })
              .where(eq(autoScheduleStages.id, existingCommentStage.id))
          } else {
            const newCommentStageId = nanoid()
            await tx
              .insert(autoScheduleStages)
              .values({
                id: newCommentStageId,
                queueId: row.id,
                kind: 'comment',
                status: 'completed',
                method: 'auto',
                providerId: 'mobile-mcp',
                providerAccountId: freshDevice.id,
                resultUrl: commentUrl,
                resultAt: commentAtIso,
                timePrecision: 'instant',
                attemptNumber: 1,
                submissionSnapshot: { ...nextSnapshot, execution: null, lastFailureScreenshotKey: null },
                createdAt: nowIso,
                updatedAt: nowIso,
              })
              .onConflictDoNothing({
                target: [autoScheduleStages.queueId, autoScheduleStages.kind],
              })
            commentStageId = newCommentStageId
          }

          await logMobileDeviceExecution(tx, {
            workspaceId: scope.workspaceId,
            deviceId: freshDevice.id,
            deviceName: freshDevice.name,
            slotNumber: nextSnapshot.deviceSlotNumber ?? null,
            jobKind: 'mobile_comment',
            targetId: commentStageId,
            contentId: row.contentId,
            contentCode: contentMeta?.contentCode ?? null,
            platform: row.platform,
            accountUsername: accountHandle,
            scheduledAt: stage.scheduledAt,
            startedAt: execution.claimedAt,
            now,
            outcome: 'comment_posted',
            resultUrl: commentUrl,
          })
        } else {
          const commentNextStatus =
            input.commentOutcome.status === 'uncertain' ? 'unknown' : 'failed'
          const commentFailureCode =
            input.commentOutcome.failureCode?.trim() ||
            (commentNextStatus === 'unknown' ? 'comment_outcome_uncertain' : 'comment_failed')
          const commentFailureMessage =
            input.commentOutcome.failureMessage?.trim() ||
            (commentNextStatus === 'unknown'
              ? 'Status komentar otomatis belum pasti — cek kolom komentar di HP'
              : 'Gagal mengirim komentar link affiliate otomatis di HP')
          const nextAttemptNumber = (existingCommentStage?.attemptNumber ?? 0) + 1
          const commentSnapshot: SubmissionSnapshot = {
            ...nextSnapshot,
            execution: null,
            lastFailureScreenshotKey: uploadedCommentScreenshotKey ?? null,
          }

          let commentStageId = existingCommentStage?.id ?? stage.id
          if (existingCommentStage) {
            await tx
              .update(autoScheduleStages)
              .set({
                status: commentNextStatus,
                method: 'auto',
                providerId: 'mobile-mcp',
                providerAccountId: freshDevice.id,
                attemptNumber: nextAttemptNumber,
                failureCode: commentFailureCode,
                failureMessage: commentFailureMessage,
                submissionSnapshot: commentSnapshot,
                updatedAt: nowIso,
              })
              .where(eq(autoScheduleStages.id, existingCommentStage.id))
          } else {
            const newCommentStageId = nanoid()
            await tx
              .insert(autoScheduleStages)
              .values({
                id: newCommentStageId,
                queueId: row.id,
                kind: 'comment',
                status: commentNextStatus,
                method: 'auto',
                providerId: 'mobile-mcp',
                providerAccountId: freshDevice.id,
                attemptNumber: nextAttemptNumber,
                failureCode: commentFailureCode,
                failureMessage: commentFailureMessage,
                submissionSnapshot: commentSnapshot,
                createdAt: nowIso,
                updatedAt: nowIso,
              })
              .onConflictDoNothing({
                target: [autoScheduleStages.queueId, autoScheduleStages.kind],
              })
            commentStageId = newCommentStageId
          }

          await tx.insert(publicationAttempts).values({
            id: nanoid(),
            queueId: row.id,
            kind: 'comment',
            attemptNumber: nextAttemptNumber,
            failureCode: commentFailureCode,
            failureMessage: commentFailureMessage,
            failedAt: nowIso,
          })

          await logMobileDeviceExecution(tx, {
            workspaceId: scope.workspaceId,
            deviceId: freshDevice.id,
            deviceName: freshDevice.name,
            slotNumber: nextSnapshot.deviceSlotNumber ?? null,
            jobKind: 'mobile_comment',
            targetId: commentStageId,
            contentId: row.contentId,
            contentCode: contentMeta?.contentCode ?? null,
            platform: row.platform,
            accountUsername: accountHandle,
            scheduledAt: stage.scheduledAt,
            startedAt: execution.claimedAt,
            now,
            outcome: input.commentOutcome.status === 'uncertain' ? 'uncertain' : 'failed',
            failureCode: commentFailureCode,
            failureMessage: commentFailureMessage,
            failureScreenshotKey: uploadedCommentScreenshotKey ?? null,
          })
        }
      }

      await syncRowStatus(tx, row.id, row.platform)
      await logMobileDeviceExecution(tx, {
        workspaceId: scope.workspaceId,
        deviceId: freshDevice.id,
        deviceName: freshDevice.name,
        slotNumber: nextSnapshot.deviceSlotNumber ?? null,
        jobKind: 'content_upload',
        targetId: stage.id,
        contentId: row.contentId,
        contentCode: contentMeta?.contentCode ?? null,
        platform: row.platform,
        accountUsername: accountHandle,
        scheduledAt: stage.scheduledAt,
        startedAt: execution.claimedAt,
        now,
        outcome: 'published',
        resultUrl: normalizedUrl,
      })
      await recordPassiveDeviceAccountHealth(tx, {
        workspaceId: scope.workspaceId,
        deviceId: freshDevice.id,
        accountId: row.accountId,
        accountUsername: accountHandle,
        platform: row.platform,
        outcome: 'published',
        nowIso,
      })
      return {
        ok: true as const,
        status: 'completed' as const,
        unggahanId,
        failureScreenshotKey: null,
      }
    }

    const nextStatus = input.outcome === 'uncertain' ? 'unknown' : 'failed'
    const failureCode =
      input.failureCode?.trim() ||
      (input.outcome === 'uncertain' ? 'mobile_upload_uncertain' : 'mobile_upload_failed')
    const failureMessage =
      input.failureMessage?.trim() ||
      (input.outcome === 'uncertain'
        ? 'Hasil unggahan belum pasti — periksa aplikasi di HP sebelum mengirim ulang'
        : 'Gagal mengunggah konten di perangkat HP')

    await tx
      .update(autoScheduleStages)
      .set({
        status: nextStatus,
        failureCode,
        failureMessage,
        submissionSnapshot: nextSnapshot,
        updatedAt: nowIso,
      })
      .where(eq(autoScheduleStages.id, stage.id))

    await tx.insert(publicationAttempts).values({
      id: nanoid(),
      queueId: row.id,
      kind: 'main',
      attemptNumber: stage.attemptNumber,
      failureCode,
      failureMessage,
      failedAt: nowIso,
    })

    await tx
      .update(workspaceDevices)
      .set({ activeJobId: null, leaseExpiresAt: null, lastSeenAt: nowIso })
      .where(
        and(
          eq(workspaceDevices.id, freshDevice.id),
          eq(workspaceDevices.workspaceId, scope.workspaceId),
        ),
      )

    await syncRowStatus(tx, row.id, row.platform)
    const [failedContentMeta] = await tx
      .select({ contentCode: contents.contentCode })
      .from(contents)
      .where(eq(contents.id, row.contentId))
      .limit(1)
    await logMobileDeviceExecution(tx, {
      workspaceId: scope.workspaceId,
      deviceId: freshDevice.id,
      deviceName: freshDevice.name,
      slotNumber: nextSnapshot.deviceSlotNumber ?? null,
      jobKind: 'content_upload',
      targetId: stage.id,
      contentId: row.contentId,
      contentCode: failedContentMeta?.contentCode ?? null,
      platform: row.platform,
      accountUsername: accountHandle,
      scheduledAt: stage.scheduledAt,
      startedAt: execution.claimedAt,
      now,
      outcome: input.outcome === 'uncertain' ? 'uncertain' : 'failed',
      failureCode,
      failureMessage,
      failureScreenshotKey: nextSnapshot.lastFailureScreenshotKey ?? null,
    })
    await recordPassiveDeviceAccountHealth(tx, {
      workspaceId: scope.workspaceId,
      deviceId: freshDevice.id,
      accountId: row.accountId,
      accountUsername: accountHandle,
      platform: row.platform,
      outcome: input.outcome,
      failureCode,
      failureMessage,
      nowIso,
    })
    return {
      ok: true as const,
      status: nextStatus,
      unggahanId: null,
      failureScreenshotKey: nextSnapshot.lastFailureScreenshotKey ?? null,
    }
    })
  } catch (error) {
    await cleanupUploadedKeys()
    throw error
  }
}

const METRICS_SYNC_MAX_ITEMS_PER_DEVICE = 3
const METRICS_SYNC_UPCOMING_GUARD_PAST_MS = 5 * 60_000
const METRICS_SYNC_UPCOMING_GUARD_FUTURE_MS = 10 * 60_000
const METRICS_SYNC_QUEUED_RETRY_MS = 60_000
const METRICS_SYNC_TIKTOK_UNCARTED_MAX_AGE_MS = 14 * 24 * 60 * 60_000
const METRICS_SYNC_TIKTOK_UNCARTED_STALE_MS = 2 * 60 * 60_000
const METRICS_SYNC_TIKTOK_UNCARTED_ATTEMPT_MS = 30 * 60_000
const METRICS_SYNC_RECENT_MAX_AGE_MS = 7 * 24 * 60 * 60_000
const METRICS_SYNC_RECENT_STALE_MS = 6 * 60 * 60_000
const METRICS_SYNC_RECENT_ATTEMPT_MS = 60 * 60_000
/** After the first week once a day is enough, up to the 30-day comparison on Uploaded (ADR-0099). */
const METRICS_SYNC_OLDER_MAX_AGE_MS = 32 * 24 * 60 * 60_000
const METRICS_SYNC_OLDER_STALE_MS = 24 * 60 * 60_000

/**
 * Selects read-only post metrics sync tasks for idle Android phones on this bridge.
 * Never picks a device with an active job, low battery (<20%), locked screen, or
 * any scheduled upload/comment/cart job within [-5m, +10m].
 */
export async function pollDueMobileMetricsSync(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  idleSerials: readonly string[],
  now = Date.now(),
): Promise<ClaimedMetricsSyncItem[]> {
  const uniqueSerials = [...new Set(idleSerials)]
  if (uniqueSerials.length === 0) return []

  const [bridge] = await db
    .select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt })
    .from(workspaceBridges)
    .where(
      and(
        eq(workspaceBridges.id, scope.bridgeId),
        eq(workspaceBridges.workspaceId, scope.workspaceId),
      ),
    )
    .limit(1)
  if (!bridge || bridge.revokedAt || bridge.generation !== scope.generation) {
    throw new WorkspaceAccessError('Credential bridge tidak lagi berlaku')
  }

  const devices = await db
    .select({
      id: workspaceDevices.id,
      name: workspaceDevices.name,
      serial: workspaceDevices.serial,
      state: workspaceDevices.state,
      activeJobId: workspaceDevices.activeJobId,
      batteryPercent: workspaceDevices.batteryPercent,
      screenLocked: workspaceDevices.screenLocked,
    })
    .from(workspaceDevices)
    .where(
      and(
        eq(workspaceDevices.workspaceId, scope.workspaceId),
        eq(workspaceDevices.bridgeId, scope.bridgeId),
        inArray(workspaceDevices.serial, uniqueSerials),
      ),
    )

  const eligibleDevices = devices.filter(
    (device) =>
      device.state === 'device' &&
      device.activeJobId === null &&
      device.screenLocked !== true &&
      (device.batteryPercent === null || device.batteryPercent >= 20),
  )
  if (eligibleDevices.length === 0) return []

  const windowStartIso = new Date(now - METRICS_SYNC_UPCOMING_GUARD_PAST_MS).toISOString()
  const windowEndIso = new Date(now + METRICS_SYNC_UPCOMING_GUARD_FUTURE_MS).toISOString()
  const eligibleIds = eligibleDevices.map((d) => d.id)

  const [upcomingStages, upcomingCarts, slots, platformSlots] = await Promise.all([
    db
      .select({ deviceId: autoScheduleStages.providerAccountId })
      .from(autoScheduleStages)
      .where(
        and(
          eq(autoScheduleStages.providerId, 'mobile-mcp'),
          inArray(autoScheduleStages.providerAccountId, eligibleIds),
          inArray(autoScheduleStages.status, ['pending', 'scheduled', 'submitting', 'progress']),
          isNotNull(autoScheduleStages.scheduledAt),
          gte(autoScheduleStages.scheduledAt, windowStartIso),
          lte(autoScheduleStages.scheduledAt, windowEndIso),
        ),
      ),
    db
      .select({ deviceId: tiktokCartJobs.deviceId })
      .from(tiktokCartJobs)
      .where(
        and(
          inArray(tiktokCartJobs.deviceId, eligibleIds),
          inArray(tiktokCartJobs.status, ['scheduled', 'submitting']),
          gte(tiktokCartJobs.scheduledAt, windowStartIso),
          lte(tiktokCartJobs.scheduledAt, windowEndIso),
        ),
      ),
    db
      .select({
        deviceId: workspaceDeviceAccountSlots.deviceId,
        slotNumber: workspaceDeviceAccountSlots.slotNumber,
        identityUsername: workspaceDeviceAccountSlots.identityUsername,
      })
      .from(workspaceDeviceAccountSlots)
      .where(
        and(
          eq(workspaceDeviceAccountSlots.workspaceId, scope.workspaceId),
          inArray(workspaceDeviceAccountSlots.deviceId, eligibleIds),
        ),
      ),
    db
      .select({
        deviceId: devicePlatformAccountSlots.deviceId,
        slotNumber: devicePlatformAccountSlots.slotNumber,
        accountId: devicePlatformAccountSlots.accountId,
        platform: devicePlatformAccountSlots.platform,
        username: accounts.username,
      })
      .from(devicePlatformAccountSlots)
      .innerJoin(accounts, eq(accounts.id, devicePlatformAccountSlots.accountId))
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, scope.workspaceId),
          inArray(devicePlatformAccountSlots.deviceId, eligibleIds),
          isNull(accounts.archivedAt),
        ),
      ),
  ])

  const busySoonIds = new Set<string>()
  for (const row of upcomingStages) if (row.deviceId) busySoonIds.add(row.deviceId)
  for (const row of upcomingCarts) busySoonIds.add(row.deviceId)
  // An agent is learning a flow on this phone; opening another app would throw it off.
  for (const deviceId of await listPhonesInCalibration(db, eligibleIds, now)) busySoonIds.add(deviceId)

  const freeDevices = eligibleDevices.filter((d) => !busySoonIds.has(d.id))
  if (freeDevices.length === 0) return []

  const deviceById = new Map(freeDevices.map((d) => [d.id, d]))
  const slotByIdentity = new Map<string, { deviceId: string; slotNumber: 1 | 2 }>()
  for (const slot of slots) {
    if (!deviceById.has(slot.deviceId)) continue
    const normalized = normalizeUsername(slot.identityUsername)
    if (!normalized) continue
    const num = slot.slotNumber === 2 ? 2 : 1
    slotByIdentity.set(normalized, { deviceId: slot.deviceId, slotNumber: num })
  }
  const slotByAccountId = new Map<string, { deviceId: string; slotNumber: 1 | 2 }>()
  for (const slot of platformSlots) {
    if (!deviceById.has(slot.deviceId)) continue
    const num = slot.slotNumber === 2 ? 2 : 1
    slotByAccountId.set(slot.accountId, { deviceId: slot.deviceId, slotNumber: num })
    const normalized = normalizeUsername(slot.username)
    if (normalized) {
      slotByIdentity.set(`${slot.platform}:${normalized}`, { deviceId: slot.deviceId, slotNumber: num })
    }
  }
  if (slotByIdentity.size === 0 && slotByAccountId.size === 0) return []

  const candidateRows = await db
    .select({
      id: unggahans.id,
      socialAccountId: unggahans.socialAccountId,
      platform: unggahans.platform,
      linkUpload: unggahans.linkUpload,
      uploadedAt: unggahans.uploadedAt,
      caption: unggahans.caption,
      cartConfirmed: unggahans.cartConfirmed,
      refreshStatus: unggahans.refreshStatus,
      lastSyncStatus: unggahans.lastSyncStatus,
      lastSyncAttemptAt: unggahans.lastSyncAttemptAt,
      latestMeasuredAt: unggahans.latestMeasuredAt,
      username: accounts.username,
      tiktokCartStatus: accounts.tiktokCartStatus,
    })
    .from(unggahans)
    .innerJoin(accounts, eq(accounts.id, unggahans.socialAccountId))
    .innerJoin(contents, eq(contents.id, unggahans.contentId))
    .where(
      and(
        inArray(unggahans.platform, ['tiktok', 'instagram']),
        or(isNull(unggahans.providerId), ne(unggahans.providerId, 'buffer')),
        or(isNull(unggahans.lastSyncStatus), ne(unggahans.lastSyncStatus, 'syncing')),
        isNull(accounts.archivedAt),
        or(eq(accounts.workspaceId, scope.workspaceId), isNull(accounts.workspaceId)),
        or(eq(contents.workspaceId, scope.workspaceId), isNull(contents.workspaceId)),
      ),
    )

  interface RankedCandidate {
    priority: number
    measuredAtMs: number
    deviceId: string
    item: ClaimedMetricsSyncItem
  }

  const ranked: RankedCandidate[] = []
  for (const row of candidateRows) {
    const link = row.linkUpload?.trim() ?? ''
    if (!/^https?:\/\//i.test(link)) continue
    const platform = row.platform === 'tiktok' ? 'tiktok' : row.platform === 'instagram' ? 'instagram' : null
    if (!platform) continue
    // Skip views-sync cycles for TikTok Upload Saja accounts that cannot attach a yellow cart.
    if (platform === 'tiktok' && row.tiktokCartStatus === 'not_ready') continue
    const identity = normalizeUsername(row.username)
    const bound =
      (row.socialAccountId ? slotByAccountId.get(row.socialAccountId) : undefined) ??
      slotByIdentity.get(`${platform}:${identity}`) ??
      slotByIdentity.get(identity)
    if (!bound) continue
    const device = deviceById.get(bound.deviceId)
    if (!device) continue

    const uploadedMs = Date.parse(row.uploadedAt)
    const ageMs = Number.isFinite(uploadedMs) ? Math.max(0, now - uploadedMs) : Number.POSITIVE_INFINITY
    const measuredMs = row.latestMeasuredAt ? Date.parse(row.latestMeasuredAt) : Number.NaN
    const staleMs = Number.isFinite(measuredMs) ? now - measuredMs : Number.POSITIVE_INFINITY
    const attemptMs = row.lastSyncAttemptAt ? Date.parse(row.lastSyncAttemptAt) : Number.NaN
    const sinceAttemptMs = Number.isFinite(attemptMs) ? now - attemptMs : Number.POSITIVE_INFINITY

    let priority: number | null = null
    if (row.refreshStatus === 'queued' && sinceAttemptMs >= METRICS_SYNC_QUEUED_RETRY_MS) {
      priority = 0
    } else if (
      platform === 'tiktok' &&
      row.cartConfirmed !== true &&
      ageMs <= METRICS_SYNC_TIKTOK_UNCARTED_MAX_AGE_MS &&
      staleMs >= METRICS_SYNC_TIKTOK_UNCARTED_STALE_MS &&
      sinceAttemptMs >= METRICS_SYNC_TIKTOK_UNCARTED_ATTEMPT_MS
    ) {
      priority = 1
    } else if (
      ageMs <= METRICS_SYNC_RECENT_MAX_AGE_MS &&
      staleMs >= METRICS_SYNC_RECENT_STALE_MS &&
      sinceAttemptMs >= METRICS_SYNC_RECENT_ATTEMPT_MS
    ) {
      priority = 2
    } else if (
      ageMs <= METRICS_SYNC_OLDER_MAX_AGE_MS &&
      staleMs >= METRICS_SYNC_OLDER_STALE_MS &&
      sinceAttemptMs >= METRICS_SYNC_RECENT_ATTEMPT_MS
    ) {
      priority = 3
    }

    if (priority === null) continue
    const snippet = row.caption ? row.caption.replace(/\s+/g, ' ').trim().slice(0, 200) : null
    ranked.push({
      priority,
      measuredAtMs: Number.isFinite(measuredMs) ? measuredMs : 0,
      deviceId: device.id,
      item: {
        unggahanId: row.id,
        deviceId: device.id,
        deviceName: device.name,
        deviceSerial: device.serial,
        slotNumber: bound.slotNumber,
        platform,
        expectedUsername: row.username.replace(/^@+/, ''),
        linkUpload: link,
        ...(snippet ? { captionSnippet: snippet } : {}),
      },
    })
  }

  ranked.sort((a, b) => a.priority - b.priority || a.measuredAtMs - b.measuredAtMs)

  const countByDevice = new Map<string, number>()
  const selected: ClaimedMetricsSyncItem[] = []
  for (const entry of ranked) {
    const count = countByDevice.get(entry.deviceId) ?? 0
    if (count >= METRICS_SYNC_MAX_ITEMS_PER_DEVICE) continue
    countByDevice.set(entry.deviceId, count + 1)
    selected.push(entry.item)
    if (selected.length >= 20) break
  }

  if (selected.length > 0) {
    const nowIso = new Date(now).toISOString()
    // Keep lastSyncStatus = 'queued' (never 'syncing') so recordSnapshot(..., 'agent')
    // accepts the measurement atomically and transitions it to 'success' / 'idle'.
    await db
      .update(unggahans)
      .set({
        lastSyncAttemptAt: nowIso,
        lastSyncStatus: 'queued',
        refreshStatus: 'queued',
        lastSyncError: null,
      })
      .where(inArray(unggahans.id, selected.map((item) => item.unggahanId)))
  }

  return selected
}

/** Records metrics read from an idle phone into `unggahans` + `unggahan_metrics`. */
export async function completeMobileMetricsSync(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  input: {
    deviceSerial: string
    results: readonly CompleteMetricsSyncItem[]
  },
  now = Date.now(),
): Promise<{ ok: true; updatedCount: number }> {
  const [bridge] = await db
    .select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt })
    .from(workspaceBridges)
    .where(
      and(
        eq(workspaceBridges.id, scope.bridgeId),
        eq(workspaceBridges.workspaceId, scope.workspaceId),
      ),
    )
    .limit(1)
  if (!bridge || bridge.revokedAt || bridge.generation !== scope.generation) {
    throw new WorkspaceAccessError('Credential bridge tidak lagi berlaku')
  }

  const [device] = await db
    .select({ id: workspaceDevices.id })
    .from(workspaceDevices)
    .where(
      and(
        eq(workspaceDevices.workspaceId, scope.workspaceId),
        eq(workspaceDevices.bridgeId, scope.bridgeId),
        eq(workspaceDevices.serial, input.deviceSerial),
      ),
    )
    .limit(1)
  if (!device) {
    throw new WorkspaceNotFoundError('Perangkat HP tidak terdaftar pada bridge ini')
  }

  const [slotRows, platformSlotRows] = await Promise.all([
    db
      .select({ identityUsername: workspaceDeviceAccountSlots.identityUsername })
      .from(workspaceDeviceAccountSlots)
      .where(
        and(
          eq(workspaceDeviceAccountSlots.workspaceId, scope.workspaceId),
          eq(workspaceDeviceAccountSlots.deviceId, device.id),
        ),
      ),
    db
      .select({ accountId: devicePlatformAccountSlots.accountId })
      .from(devicePlatformAccountSlots)
      .innerJoin(accounts, eq(accounts.id, devicePlatformAccountSlots.accountId))
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, scope.workspaceId),
          eq(devicePlatformAccountSlots.deviceId, device.id),
          isNull(accounts.archivedAt),
        ),
      ),
  ])
  const boundIdentities = new Set(slotRows.map((row) => normalizeUsername(row.identityUsername)))
  const boundAccountIds = new Set(platformSlotRows.map((row) => row.accountId))

  const ids = [...new Set(input.results.map((r) => r.unggahanId))]
  const existingRows =
    ids.length > 0
      ? await db
          .select({
            id: unggahans.id,
            socialAccountId: unggahans.socialAccountId,
            username: accounts.username,
          })
          .from(unggahans)
          .innerJoin(accounts, eq(accounts.id, unggahans.socialAccountId))
          .innerJoin(contents, eq(contents.id, unggahans.contentId))
          .where(
            and(
              inArray(unggahans.id, ids),
              inArray(unggahans.platform, ['tiktok', 'instagram']),
              or(isNull(unggahans.providerId), ne(unggahans.providerId, 'buffer')),
              isNull(accounts.archivedAt),
              or(eq(accounts.workspaceId, scope.workspaceId), isNull(accounts.workspaceId)),
              or(eq(contents.workspaceId, scope.workspaceId), isNull(contents.workspaceId)),
            ),
          )
      : []
  const allowedIds = new Set(
    existingRows
      .filter(
        (row) =>
          (row.socialAccountId && boundAccountIds.has(row.socialAccountId)) ||
          boundIdentities.has(normalizeUsername(row.username)),
      )
      .map((row) => row.id),
  )

  const measuredAt = new Date(now).toISOString()
  let updatedCount = 0
  for (const entry of input.results) {
    if (!allowedIds.has(entry.unggahanId)) continue
    const cleanMetrics: Record<string, number> = {}
    if (entry.ok && entry.metrics) {
      for (const [key, value] of Object.entries(entry.metrics)) {
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
          cleanMetrics[key] = Math.round(value)
        }
      }
    }
    if (entry.ok && Object.keys(cleanMetrics).length > 0) {
      const saved = await recordSnapshot(db, entry.unggahanId, cleanMetrics, 'agent', measuredAt)
      if (saved) updatedCount += 1
    } else {
      await db
        .update(unggahans)
        .set({
          lastSyncStatus: 'failed',
          lastSyncError: (entry.error ?? 'Gagal membaca metrik di layar HP').slice(0, 300),
          refreshStatus: 'idle',
        })
        .where(eq(unggahans.id, entry.unggahanId))
    }
  }

  return { ok: true, updatedCount }
}

const ACCOUNT_CHECK_PLATFORMS: readonly MobileMcpPlatform[] = [
  'tiktok',
  'shopee',
  'instagram',
  'facebook',
]
const ACCOUNT_CHECK_GUARD_PAST_MS = 5 * 60_000
const ACCOUNT_CHECK_GUARD_FUTURE_MS = 15 * 60_000
const ACCOUNT_CHECK_MAX_DEVICES_PER_POLL = 4

/**
 * Passive account health refresh driven by real upload/cart/comment execution outcomes.
 * Zero extra screen navigation — updates `device_platform_states` & `device_platform_account_slots`
 * directly from what the phone just proved during job execution.
 */
async function recordPassiveDeviceAccountHealth(
  tx: DbConnection,
  input: {
    workspaceId: string
    deviceId: string
    accountId: string
    accountUsername: string
    platform: string
    outcome: 'published' | 'failed' | 'uncertain'
    failureCode?: string
    failureMessage?: string
    nowIso: string
  },
): Promise<void> {
  const normalizedPlatform = input.platform.trim().toLowerCase()
  if (!isMobileMcpPlatform(normalizedPlatform)) return

  const cleanUsername = normalizeUsername(input.accountUsername)
  const handle = cleanUsername ? `@${cleanUsername}` : null

  if (input.outcome === 'published') {
    await tx
      .insert(devicePlatformStates)
      .values({
        workspaceId: input.workspaceId,
        deviceId: input.deviceId,
        platform: normalizedPlatform,
        appInstalled: true,
        loginState: 'logged_in',
        activeHandle: handle,
        statusMessage: 'Terverifikasi saat eksekusi otomatis',
        checkedAt: input.nowIso,
        updatedAt: input.nowIso,
      })
      .onConflictDoUpdate({
        target: [
          devicePlatformStates.workspaceId,
          devicePlatformStates.deviceId,
          devicePlatformStates.platform,
        ],
        set: {
          appInstalled: true,
          loginState: 'logged_in',
          ...(handle ? { activeHandle: handle } : {}),
          statusMessage: 'Terverifikasi saat eksekusi otomatis',
          checkedAt: input.nowIso,
          updatedAt: input.nowIso,
        },
      })

    await tx
      .update(devicePlatformAccountSlots)
      .set({
        sessionStatus: 'verified',
        ...(handle ? { detectedHandle: handle } : {}),
        statusMessage: 'Terverifikasi saat eksekusi otomatis',
        verifiedAt: input.nowIso,
        updatedAt: input.nowIso,
      })
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, input.workspaceId),
          eq(devicePlatformAccountSlots.deviceId, input.deviceId),
          eq(devicePlatformAccountSlots.accountId, input.accountId),
        ),
      )
    return
  }

  const code = input.failureCode?.trim().toLowerCase() ?? ''
  if (code === 'login_required') {
    const message = input.failureMessage?.trim() || 'Aplikasi meminta login ulang di HP'
    await tx
      .insert(devicePlatformStates)
      .values({
        workspaceId: input.workspaceId,
        deviceId: input.deviceId,
        platform: normalizedPlatform,
        appInstalled: true,
        loginState: 'logged_out',
        activeHandle: null,
        statusMessage: message,
        checkedAt: input.nowIso,
        updatedAt: input.nowIso,
      })
      .onConflictDoUpdate({
        target: [
          devicePlatformStates.workspaceId,
          devicePlatformStates.deviceId,
          devicePlatformStates.platform,
        ],
        set: {
          appInstalled: true,
          loginState: 'logged_out',
          activeHandle: null,
          statusMessage: message,
          checkedAt: input.nowIso,
          updatedAt: input.nowIso,
        },
      })

    await tx
      .update(devicePlatformAccountSlots)
      .set({
        sessionStatus: 'logged_out',
        statusMessage: message,
        updatedAt: input.nowIso,
      })
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, input.workspaceId),
          eq(devicePlatformAccountSlots.deviceId, input.deviceId),
          eq(devicePlatformAccountSlots.platform, normalizedPlatform),
        ),
      )
    return
  }

  if (code === 'app_not_installed') {
    const message = input.failureMessage?.trim() || 'Aplikasi belum terpasang di HP'
    await tx
      .insert(devicePlatformStates)
      .values({
        workspaceId: input.workspaceId,
        deviceId: input.deviceId,
        platform: normalizedPlatform,
        appInstalled: false,
        loginState: 'app_missing',
        activeHandle: null,
        statusMessage: message,
        checkedAt: input.nowIso,
        updatedAt: input.nowIso,
      })
      .onConflictDoUpdate({
        target: [
          devicePlatformStates.workspaceId,
          devicePlatformStates.deviceId,
          devicePlatformStates.platform,
        ],
        set: {
          appInstalled: false,
          loginState: 'app_missing',
          activeHandle: null,
          statusMessage: message,
          checkedAt: input.nowIso,
          updatedAt: input.nowIso,
        },
      })

    await tx
      .update(devicePlatformAccountSlots)
      .set({
        sessionStatus: 'app_missing',
        statusMessage: message,
        updatedAt: input.nowIso,
      })
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, input.workspaceId),
          eq(devicePlatformAccountSlots.deviceId, input.deviceId),
          eq(devicePlatformAccountSlots.platform, normalizedPlatform),
        ),
      )
    return
  }

  if (code === 'account_switch_failed') {
    const message = input.failureMessage?.trim() || 'Akun aktif di HP tidak cocok dengan slot'
    await tx
      .update(devicePlatformAccountSlots)
      .set({
        sessionStatus: 'mismatch',
        statusMessage: message,
        updatedAt: input.nowIso,
      })
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, input.workspaceId),
          eq(devicePlatformAccountSlots.deviceId, input.deviceId),
          eq(devicePlatformAccountSlots.accountId, input.accountId),
        ),
      )
  }
}

/**
 * Selects idle phones on this bridge that are due for either a manual on-demand
 * account inspection (`accounts_check_queued_at`) or the daily 24-hour background check.
 */
export async function pollDueDeviceAccountChecks(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  idleSerials: readonly string[],
  now = Date.now(),
): Promise<ClaimedDeviceAccountCheck[]> {
  const uniqueSerials = [...new Set(idleSerials)]
  if (uniqueSerials.length === 0) return []

  const [bridge] = await db
    .select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt })
    .from(workspaceBridges)
    .where(
      and(
        eq(workspaceBridges.id, scope.bridgeId),
        eq(workspaceBridges.workspaceId, scope.workspaceId),
      ),
    )
    .limit(1)
  if (!bridge || bridge.revokedAt || bridge.generation !== scope.generation) {
    throw new WorkspaceAccessError('Credential bridge tidak lagi berlaku')
  }

  const deviceRows = await db
    .select({
      id: workspaceDevices.id,
      name: workspaceDevices.name,
      serial: workspaceDevices.serial,
      state: workspaceDevices.state,
      activeJobId: workspaceDevices.activeJobId,
      batteryPercent: workspaceDevices.batteryPercent,
      screenLocked: workspaceDevices.screenLocked,
      accountsCheckQueuedAt: workspaceDevices.accountsCheckQueuedAt,
      accountsCheckedAt: workspaceDevices.accountsCheckedAt,
    })
    .from(workspaceDevices)
    .where(
      and(
        eq(workspaceDevices.workspaceId, scope.workspaceId),
        eq(workspaceDevices.bridgeId, scope.bridgeId),
        inArray(workspaceDevices.serial, uniqueSerials),
      ),
    )

  const idleOnlineDevices = deviceRows.filter(
    (d) => d.state === 'device' && d.activeJobId === null && d.screenLocked !== true,
  )
  if (idleOnlineDevices.length === 0) return []

  const eligibleIds = idleOnlineDevices.map((d) => d.id)
  const windowStartIso = new Date(now - ACCOUNT_CHECK_GUARD_PAST_MS).toISOString()
  const windowEndIso = new Date(now + ACCOUNT_CHECK_GUARD_FUTURE_MS).toISOString()

  const [upcomingStages, upcomingCarts] = await Promise.all([
    db
      .select({ deviceId: autoScheduleStages.providerAccountId })
      .from(autoScheduleStages)
      .where(
        and(
          eq(autoScheduleStages.providerId, 'mobile-mcp'),
          inArray(autoScheduleStages.providerAccountId, eligibleIds),
          inArray(autoScheduleStages.status, ['pending', 'scheduled', 'submitting', 'progress']),
          isNotNull(autoScheduleStages.scheduledAt),
          gte(autoScheduleStages.scheduledAt, windowStartIso),
          lte(autoScheduleStages.scheduledAt, windowEndIso),
        ),
      ),
    db
      .select({ deviceId: tiktokCartJobs.deviceId })
      .from(tiktokCartJobs)
      .where(
        and(
          inArray(tiktokCartJobs.deviceId, eligibleIds),
          inArray(tiktokCartJobs.status, ['scheduled', 'submitting']),
          gte(tiktokCartJobs.scheduledAt, windowStartIso),
          lte(tiktokCartJobs.scheduledAt, windowEndIso),
        ),
      ),
  ])

  const busySoonIds = new Set<string>()
  for (const row of upcomingStages) if (row.deviceId) busySoonIds.add(row.deviceId)
  for (const row of upcomingCarts) busySoonIds.add(row.deviceId)
  // An agent is learning a flow on this phone; opening another app would throw it off.
  for (const deviceId of await listPhonesInCalibration(db, eligibleIds, now)) busySoonIds.add(deviceId)

  const dueChecks: ClaimedDeviceAccountCheck[] = []
  const manualClaimedIds: string[] = []

  for (const device of idleOnlineDevices) {
    if (busySoonIds.has(device.id)) continue

    const queuedMs = device.accountsCheckQueuedAt ? Date.parse(device.accountsCheckQueuedAt) : Number.NaN
    const checkedMs = device.accountsCheckedAt ? Date.parse(device.accountsCheckedAt) : Number.NaN

    const isManualDue =
      Number.isFinite(queuedMs) && (!Number.isFinite(checkedMs) || queuedMs > checkedMs)
    const isDailyDue =
      !isManualDue &&
      (device.batteryPercent === null || device.batteryPercent >= 20) &&
      (!Number.isFinite(checkedMs) || now - checkedMs >= DEVICE_ACCOUNT_CHECK_STALE_MS)

    if (!isManualDue && !isDailyDue) continue
    dueChecks.push({
      deviceId: device.id,
      deviceName: device.name,
      deviceSerial: device.serial,
      platforms: [...ACCOUNT_CHECK_PLATFORMS],
      reason: isManualDue ? 'manual' : 'daily',
    })
  }

  // Prioritize explicit manual checks before daily background checks.
  dueChecks.sort((a, b) => {
    if (a.reason !== b.reason) return a.reason === 'manual' ? -1 : 1
    return a.deviceName.localeCompare(b.deviceName)
  })

  const selected = dueChecks.slice(0, ACCOUNT_CHECK_MAX_DEVICES_PER_POLL)
  for (const check of selected) {
    if (check.reason === 'manual') manualClaimedIds.push(check.deviceId)
  }

  if (manualClaimedIds.length > 0) {
    await db
      .update(workspaceDevices)
      .set({ accountsCheckQueuedAt: null })
      .where(
        and(
          eq(workspaceDevices.workspaceId, scope.workspaceId),
          inArray(workspaceDevices.id, manualClaimedIds),
        ),
      )
  }

  return selected
}

/**
 * Persists per-platform login inspection results reported by a phone, updates
 * bound slot health statuses, and auto-binds Slot 1 when an unbound platform's
 * detected handle uniquely matches one unbound active `accounts` row.
 */
export async function completeDeviceAccountCheck(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  input: {
    deviceSerial: string
    results: readonly DevicePlatformCheckResult[]
  },
  now = Date.now(),
): Promise<{ ok: true; updatedPlatforms: number; autoLinkedCount: number }> {
  const [bridge] = await db
    .select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt })
    .from(workspaceBridges)
    .where(
      and(
        eq(workspaceBridges.id, scope.bridgeId),
        eq(workspaceBridges.workspaceId, scope.workspaceId),
      ),
    )
    .limit(1)
  if (!bridge || bridge.revokedAt || bridge.generation !== scope.generation) {
    throw new WorkspaceAccessError('Credential bridge tidak lagi berlaku')
  }

  const [device] = await db
    .select({ id: workspaceDevices.id, name: workspaceDevices.name })
    .from(workspaceDevices)
    .where(
      and(
        eq(workspaceDevices.workspaceId, scope.workspaceId),
        eq(workspaceDevices.bridgeId, scope.bridgeId),
        eq(workspaceDevices.serial, input.deviceSerial),
      ),
    )
    .limit(1)
  if (!device) {
    throw new WorkspaceNotFoundError('Perangkat HP tidak terdaftar pada bridge ini')
  }

  const nowIso = new Date(now).toISOString()

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`device-platform-slots:${scope.workspaceId}:${device.id}`}))`,
    )

    await tx
      .update(workspaceDevices)
      .set({
        accountsCheckedAt: nowIso,
        accountsCheckQueuedAt: null,
        lastSeenAt: nowIso,
      })
      .where(
        and(
          eq(workspaceDevices.id, device.id),
          eq(workspaceDevices.workspaceId, scope.workspaceId),
        ),
      )

    const [boundSlots, allWorkspaceBoundAccountIds, activeAccounts] = await Promise.all([
      tx
        .select({
          accountId: devicePlatformAccountSlots.accountId,
          platform: devicePlatformAccountSlots.platform,
          slotNumber: devicePlatformAccountSlots.slotNumber,
          sessionStatus: devicePlatformAccountSlots.sessionStatus,
          username: accounts.username,
          persona: accounts.persona,
        })
        .from(devicePlatformAccountSlots)
        .innerJoin(accounts, eq(accounts.id, devicePlatformAccountSlots.accountId))
        .where(
          and(
            eq(devicePlatformAccountSlots.workspaceId, scope.workspaceId),
            eq(devicePlatformAccountSlots.deviceId, device.id),
            isNull(accounts.archivedAt),
          ),
        ),
      tx
        .select({ accountId: devicePlatformAccountSlots.accountId })
        .from(devicePlatformAccountSlots)
        .where(eq(devicePlatformAccountSlots.workspaceId, scope.workspaceId)),
      tx
        .select({
          id: accounts.id,
          platform: accounts.platform,
          username: accounts.username,
          persona: accounts.persona,
        })
        .from(accounts)
        .where(
          and(
            isNull(accounts.archivedAt),
            eq(accounts.status, 'active'),
            or(isNull(accounts.workspaceId), eq(accounts.workspaceId, scope.workspaceId)),
          ),
        ),
    ])

    const alreadyBoundAccountIds = new Set(allWorkspaceBoundAccountIds.map((r) => r.accountId))
    let updatedPlatforms = 0
    let autoLinkedCount = 0

    for (const entry of input.results) {
      const activeHandle = entry.activeHandle?.trim() || null
      const statusMessage = entry.statusMessage?.trim() || null

      await tx
        .insert(devicePlatformStates)
        .values({
          workspaceId: scope.workspaceId,
          deviceId: device.id,
          platform: entry.platform,
          appInstalled: entry.appInstalled,
          loginState: entry.loginState,
          activeHandle,
          statusMessage,
          checkedAt: nowIso,
          updatedAt: nowIso,
        })
        .onConflictDoUpdate({
          target: [
            devicePlatformStates.workspaceId,
            devicePlatformStates.deviceId,
            devicePlatformStates.platform,
          ],
          set: {
            appInstalled: entry.appInstalled,
            loginState: entry.loginState,
            activeHandle,
            statusMessage,
            checkedAt: nowIso,
            updatedAt: nowIso,
          },
        })
      updatedPlatforms += 1

      const platformSlots = boundSlots.filter((slot) => slot.platform === entry.platform)

      if (platformSlots.length > 0) {
        for (const slot of platformSlots) {
          let nextStatus: DevicePlatformSessionStatus = 'unchecked'
          let nextMessage: string | null = statusMessage
          let nextVerifiedAt: string | null | undefined

          // A check that failed proves nothing, not even that the app is missing (which blocks planning).
          if (entry.loginState === 'check_failed') {
            nextStatus = 'error'
            nextMessage = statusMessage ?? 'Pengecekan sesi akun gagal'
          } else if (entry.loginState === 'app_missing' || !entry.appInstalled) {
            nextStatus = 'app_missing'
            nextMessage = statusMessage ?? 'Aplikasi belum terpasang di HP'
          } else if (entry.loginState === 'logged_out') {
            nextStatus = 'logged_out'
            nextMessage = statusMessage ?? 'Aplikasi meminta login ulang di HP'
          } else if (entry.loginState === 'logged_in') {
            if (activeHandle) {
              if (doesDetectedHandleMatchAccount(activeHandle, slot)) {
                nextStatus = 'verified'
                nextMessage = 'Sesi aktif terverifikasi'
                nextVerifiedAt = nowIso
              } else if (platformSlots.length === 1 && slot.slotNumber === 1) {
                nextStatus = 'mismatch'
                nextMessage = `Akun aktif di HP adalah ${activeHandle}`
              } else if (slot.sessionStatus === 'verified') {
                // On a 2-slot phone, the other slot is currently foregrounded; preserve verified status.
                nextStatus = 'verified'
                nextMessage = `Sesi terverifikasi (saat ini aktif: ${activeHandle})`
              } else {
                nextStatus = 'unchecked'
                nextMessage = `Akun aktif saat cek terakhir: ${activeHandle}`
              }
            } else {
              nextStatus = 'verified'
              nextMessage = 'Aplikasi sudah login di HP'
              nextVerifiedAt = nowIso
            }
          }

          await tx
            .update(devicePlatformAccountSlots)
            .set({
              sessionStatus: nextStatus,
              detectedHandle: activeHandle,
              statusMessage: nextMessage,
              ...(nextVerifiedAt !== undefined ? { verifiedAt: nextVerifiedAt } : {}),
              updatedAt: nowIso,
            })
            .where(
              and(
                eq(devicePlatformAccountSlots.workspaceId, scope.workspaceId),
                eq(devicePlatformAccountSlots.accountId, slot.accountId),
              ),
            )
        }
        continue
      }

      // Auto-link Slot 1 when this platform has 0 bound slots and detected handle uniquely matches 1 unbound active account.
      if (entry.loginState === 'logged_in' && activeHandle) {
        const candidates = activeAccounts.filter(
          (acc) =>
            acc.platform.trim().toLowerCase() === entry.platform &&
            !alreadyBoundAccountIds.has(acc.id) &&
            doesDetectedHandleMatchAccount(activeHandle, acc),
        )
        if (candidates.length === 1) {
          const matched = candidates[0]
          await tx
            .insert(devicePlatformAccountSlots)
            .values({
              workspaceId: scope.workspaceId,
              deviceId: device.id,
              platform: entry.platform,
              slotNumber: 1,
              accountId: matched.id,
              sessionStatus: 'verified',
              detectedHandle: activeHandle,
              statusMessage: 'Tertaut otomatis dari deteksi akun HP',
              verifiedAt: nowIso,
              createdAt: nowIso,
              updatedAt: nowIso,
            })
            .onConflictDoNothing()
          alreadyBoundAccountIds.add(matched.id)
          autoLinkedCount += 1
        }
      }
    }

    return { ok: true as const, updatedPlatforms, autoLinkedCount }
  })
}

/** HTTP handler for `POST /api/internal-mobile-upload/jobs`. */
export async function handleMobileUploadJobsRequest(
  request: Request,
  deps?: {
    db?: DbConnection
    now?: () => number
    storageReady?: () => boolean
    storeScreenshot?: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>
    deleteScreenshot?: (key: string) => Promise<void>
  },
): Promise<Response> {
  try {
    const db = deps?.db ?? (await getDbOrThrow())
    const scope = await authenticateMobileUploadBridge(db, request.headers.get('authorization'))
    // Bridge credential is already verified; allow up to 8 MB for optional base64 phone failure screenshots.
    const rawBody = await readAuthJson(request, 8 * 1024 * 1024)
    const parsed = mobileUploadJobRequestSchema.safeParse(rawBody)
    if (!parsed.success) {
      throw new WorkspaceInputError('Payload job upload mobile tidak valid')
    }
    const now = (deps?.now ?? Date.now)()
    const payload = parsed.data

    if (payload.action === 'poll_due_jobs') {
      if (payload.connectorBundleSha256) {
        await recordConnectorBridgeRuntime(
          db,
          scope.bridgeId,
          payload.connectorBundleSha256,
          now,
        ).catch(() => {})
      }
      const [jobs, calibration] = await Promise.all([
        pollDueMobileUploadJobs(db, scope, payload.onlineSerials, now, payload.deviceTelemetry),
        getMobileCalibrationConfig(db),
      ])
      return NextResponse.json({ jobs, calibration }, { headers: PRIVATE_NO_STORE })
    }
    if (payload.action === 'checkpoint_job') {
      const result = await checkpointMobileUploadJob(db, scope, payload, now)
      return NextResponse.json(result, { headers: PRIVATE_NO_STORE })
    }
    if (payload.action === 'poll_due_metrics_sync') {
      const [items, calibration] = await Promise.all([
        pollDueMobileMetricsSync(db, scope, payload.idleSerials, now),
        getMobileCalibrationConfig(db),
      ])
      return NextResponse.json({ items, calibration }, { headers: PRIVATE_NO_STORE })
    }
    if (payload.action === 'complete_metrics_sync') {
      const result = await completeMobileMetricsSync(db, scope, payload, now)
      return NextResponse.json(result, { headers: PRIVATE_NO_STORE })
    }
    if (payload.action === 'poll_due_account_checks') {
      const [checks, calibration] = await Promise.all([
        pollDueDeviceAccountChecks(db, scope, payload.idleSerials, now),
        getMobileCalibrationConfig(db),
      ])
      return NextResponse.json({ checks, calibration }, { headers: PRIVATE_NO_STORE })
    }
    if (payload.action === 'complete_account_check') {
      const result = await completeDeviceAccountCheck(db, scope, payload, now)
      return NextResponse.json(result, { headers: PRIVATE_NO_STORE })
    }
    if (payload.action === 'poll_due_flow_runs') {
      const work = await pollDueFlowRuns(db, scope, payload.idleSerials, now)
      return NextResponse.json(work, { headers: PRIVATE_NO_STORE })
    }
    if (payload.action === 'complete_flow_preparation') {
      await completeFlowPreparation(db, scope, payload, now)
      return NextResponse.json({ ok: true }, { headers: PRIVATE_NO_STORE })
    }
    if (payload.action === 'get_upload_flow') {
      const target = await resolveClaimedUpload(db, scope, payload)
      const flow = target ? await openUploadFlowRun(db, target, now) : null
      return NextResponse.json({ flow }, { headers: PRIVATE_NO_STORE })
    }
    if (payload.action === 'report_flow_step') {
      await reportConnectorFlowStep(db, scope, payload, now)
      return NextResponse.json({ ok: true }, { headers: PRIVATE_NO_STORE })
    }
    if (payload.action === 'complete_flow_run') {
      await completeFlowRun(db, scope, payload, now, {
        storageReady: deps?.storageReady,
        storeScreenshot: deps?.storeScreenshot,
      })
      return NextResponse.json({ ok: true }, { headers: PRIVATE_NO_STORE })
    }
    const result = await completeMobileUploadJob(db, scope, payload, now, {
      storageReady: deps?.storageReady,
      storeScreenshot: deps?.storeScreenshot,
      deleteScreenshot: deps?.deleteScreenshot,
    })
    return NextResponse.json(result, { headers: PRIVATE_NO_STORE })
  } catch (error) {
    if (error instanceof WorkspaceAccessError) {
      return NextResponse.json({ error: error.message }, { status: 401, headers: PRIVATE_NO_STORE })
    }
    if (error instanceof WorkspaceInputError) {
      return NextResponse.json({ error: error.message }, { status: 400, headers: PRIVATE_NO_STORE })
    }
    if (error instanceof WorkspaceNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404, headers: PRIVATE_NO_STORE })
    }
    if (error instanceof WorkspaceConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409, headers: PRIVATE_NO_STORE })
    }
    console.error('POST /api/internal-mobile-upload/jobs failed:', error)
    return NextResponse.json(
      { error: 'Scheduler upload mobile sementara tidak tersedia' },
      { status: 503, headers: PRIVATE_NO_STORE },
    )
  }
}
