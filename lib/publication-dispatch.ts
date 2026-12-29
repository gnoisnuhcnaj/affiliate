import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  publicationAttempts,
  bufferConnections,
  unggahans,
} from '@/db/schema'
import type { AutomateToolStageClient } from './automate-tools/types'
import { someProviderSupportsComment } from './automate-tools/metadata'
import { providerMetadata } from './automate-tools/metadata'
import { contentMediaKeys } from './publication-media'
import { getEngineScope } from './automate-tools/credentials'
import type { SubmissionSnapshot } from './buffer-recovery-types'
import { photoPublicUrl, r2Configured } from './r2'
import { uploadKindFor } from '@/connector/protocol/mobile-flow'
import { listPhotoPhones } from './mobile-flows'
import { mediaKindFor, mediaProxyUrl } from './photos'
import { getQueueRow } from './api-auto-schedule'
import { accountIdentityKey, normalizeUsername } from './auto-schedule'
import {
  getBrokenDeviceSlotIssue,
  isDeviceSlotLive,
  isMobileMcpPlatform,
  type AccountDeviceSlotSummary,
  photoPhoneKey,
} from './device-slot-types'
import {
  DEVICE_ACCOUNT_BLOCK_MINUTES,
  DEVICE_SCHEDULE_BUFFER_MINUTES,
  findConflictingDeviceEntry,
  normalizeFutureScheduledAt,
} from './publication-scheduling'
import { MOBILE_CAROUSEL_UNSUPPORTED } from './mobile-weekly-planner-shared'
import { listActiveDeviceScheduleEntries } from './tiktok-cart-scheduling'
import { composeCommentBlocks, listPublicationLinks } from './publication-draft'
import { computeOverallStatus } from './publication-status'
import { ensureStages, getStage, stagesForPlatform, type StageKind } from './publication-stages'

/**
 * Automatic dispatch of one stage, plus the availability gate behind the
 * red/green button.
 *
 * The ordering here is the whole safety story: a stage is CLAIMED in the
 * database first, and only then is the network touched. That way a second click
 * (or a second staff member) loses the claim instead of sending a second post,
 * and a crash between claim and response leaves a durable 'unknown' rather than
 * silently forgetting the post exists.
 */

export type AutoAvailability = {
  ready: boolean
  supportedStages: 'none' | 'main' | 'main_and_comment'
  reasonCode:
    | 'ready'
    | 'device_offline'
    | 'device_logged_out'
    | 'device_app_missing'
    | 'device_account_mismatch'
    | 'engine_unconfigured'
    | 'platform_unsupported'
    | 'account_unlinked'
    | 'connection_unverified'
    | 'account_mismatch'
    | 'connection_mismatch'
    | 'comment_unsupported'
  reason: string
}

export interface AvailabilityRow {
  platform: string
  accountId: string
  status: string
  integrationId?: string | null
  connectionStatus?: string | null
  integrationPlatform?: string | null
  providerId?: string
  deviceSlot?: AccountDeviceSlotSummary | null
  now?: number
}

/**
 * Determine whether a queue row should execute through Mobile MCP rather than
 * a cloud API provider (PostNify / Buffer).
 */
export function usesMobileMcpForRow(
  row: Pick<AvailabilityRow, 'platform' | 'providerId' | 'integrationId' | 'connectionStatus' | 'deviceSlot'>,
): boolean {
  if (!row.deviceSlot || !isMobileMcpPlatform(row.platform)) return false
  if (row.providerId === 'mobile-mcp') return true
  const api = providerMetadata(row.providerId ?? 'postnify')
  if (api?.autoPublishablePlatforms.includes(row.platform) && row.integrationId && row.connectionStatus === 'connected') {
    return false
  }
  return true
}

/**
 * Comment automation stays OFF until its auth path ships.
 *
 * CORRECTION 2026-09-23: the provider DOES expose a comment endpoint —
 * `POST /posts/{id}/comments` exists in its OpenAPI spec
 * (platform.postnify.com/api/docs-json) — but it lives on the SESSION-auth
 * surface, and our API key is only honoured on `/public/v1/*` (every header
 * variant probed returns 401 there). The earlier finding of "no comment
 * endpoint" (.scratch/auto-schedule-publication/provider-contract-findings.md)
 * meant "none reachable with what we hold". Flipping this on requires a
 * separate PR that logs in with Postnify credentials instead; until then the
 * UI shows the comment Auto item disabled with a "Not connected" badge.
 */
export const COMMENT_AUTOMATION_SUPPORTED: boolean = someProviderSupportsComment()

export function availabilityForRow(row: AvailabilityRow, automateToolConfigured: boolean): AutoAvailability {
  if (usesMobileMcpForRow(row) && row.deviceSlot) {
    const broken = getBrokenDeviceSlotIssue(row.deviceSlot, row.platform)
    if (broken) {
      return {
        ready: false,
        supportedStages: 'none',
        reasonCode: broken.code,
        reason: broken.message,
      }
    }
    const live = isDeviceSlotLive(row.deviceSlot, row.now)
    const supportedStages = row.platform === 'facebook' ? 'main_and_comment' : 'main'
    if (!live) {
      return {
        ready: true,
        supportedStages,
        reasonCode: 'device_offline',
        reason:
          row.platform === 'facebook'
            ? `Terjadwal beserta komentar otomatis melalui ${row.deviceSlot.deviceName} (Slot ${row.deviceSlot.slotNumber}/2) — HP sedang offline`
            : `Terjadwal melalui ${row.deviceSlot.deviceName} (Slot ${row.deviceSlot.slotNumber}/2) — HP sedang offline`,
      }
    }
    if (row.platform === 'facebook') {
      return {
        ready: true,
        supportedStages: 'main_and_comment',
        reasonCode: 'ready',
        reason: `Siap dijadwalkan beserta komentar otomatis via ${row.deviceSlot.deviceName} (Slot ${row.deviceSlot.slotNumber}/2)`,
      }
    }
    return {
      ready: true,
      supportedStages: 'main',
      reasonCode: 'ready',
      reason: `Siap dijadwalkan via ${row.deviceSlot.deviceName} (Slot ${row.deviceSlot.slotNumber}/2)`,
    }
  }
  if (!automateToolConfigured) {
    return {
      ready: false,
      supportedStages: 'none',
      reasonCode: 'engine_unconfigured',
      reason: 'Automate Tools belum dikonfigurasi',
    }
  }
  const capabilities = providerMetadata(row.providerId ?? 'postnify')
  if (row.platform === 'threads' && capabilities && !capabilities.supportsThreadsBundle) {
    return { ready: false, supportedStages: 'none', reasonCode: 'platform_unsupported', reason: 'Posting Threads beserta balasan otomatis memerlukan Buffer' }
  }
  if (!capabilities?.autoPublishablePlatforms.includes(row.platform)) {
    return {
      ready: false,
      supportedStages: 'none',
      reasonCode: 'platform_unsupported',
      reason:
        row.platform === 'shopee'
          ? 'Integrasi device Shopee belum tersedia — catat secara manual'
          : `Platform ${row.platform} belum bisa diposting otomatis`,
    }
  }
  if (!row.integrationId) {
    return {
      ready: false,
      supportedStages: 'none',
      reasonCode: 'account_unlinked',
      reason: 'Akun belum terhubung ke mesin posting',
    }
  }
  if (row.integrationPlatform && row.integrationPlatform !== row.platform) {
    return {
      ready: false,
      supportedStages: 'none',
      reasonCode: 'account_mismatch',
      reason: `Integration terhubung untuk ${row.integrationPlatform}, bukan ${row.platform}`,
    }
  }
  // 'unknown' means linked but never checked — not a failure, but not a licence
  // to post either (CONTEXT.md, Status Koneksi Automate Tools).
  if (row.connectionStatus !== 'connected') {
    return {
      ready: false,
      supportedStages: 'none',
      // 'mismatch' gets its own code because the fix is the opposite one
      // (ADR-0037): the tool connection is healthy and points at the wrong
      // account, so re-picking the account is what helps. Telling that operator
      // to reconnect the tool — the advice for 'broken' — sends them in a
      // circle and never repairs anything.
      reasonCode: row.connectionStatus === 'mismatch' ? 'connection_mismatch' : 'connection_unverified',
      reason:
        row.connectionStatus === 'mismatch'
          ? 'Koneksi menunjuk integrasi yang salah — pilih ulang di registry Akun'
          : row.connectionStatus === 'broken'
            ? 'Koneksi akun terputus — sambungkan ulang di registry Akun'
            : 'Koneksi akun belum pernah diperiksa',
    }
  }
  if (row.platform === 'threads' && capabilities.supportsThreadsBundle) return { ready: true, supportedStages: 'main', reasonCode: 'ready', reason: 'Postingan utama dan balasan dikirim bersama melalui Buffer' }
  if (!capabilities.supportsComments) {
    return {
      ready: true,
      supportedStages: 'main',
      reasonCode: 'comment_unsupported',
      reason: 'Postingan utama otomatis tersedia; komentar perlu dicatat manual',
    }
  }
  return { ready: true, supportedStages: 'main_and_comment', reasonCode: 'ready', reason: 'Siap diposting' }
}

export interface StartResult {
  ok: boolean
  error?: string
  stage?: string
  externalId?: string
}

/**
 * Claim a stage for one caller.
 *
 * The claim is a conditional UPDATE, so two concurrent callers cannot both win:
 * the loser updates zero rows. It is not a read-then-write, which is exactly
 * the pattern that lets two requests see "pending" and both dispatch.
 */
export async function claimStage(
  db: DbConnection,
  queueId: string,
  kind: StageKind,
  attemptToken: string = nanoid(),
  target?: { providerId: string; accountId: string; organizationId?: string; scopeRevision?: number; connectionId?: string },
  submission?: { at: string; snapshot: SubmissionSnapshot },
  scheduledAt?: string,
): Promise<{ ok: boolean; claim?: string; attemptNumber?: number }> {
  const stage = await getStage(db, queueId, kind)
  if (!stage) return { ok: false }
  const isMobileReschedule =
    target?.providerId === 'mobile-mcp' &&
    stage.status === 'progress' &&
    stage.providerId === 'mobile-mcp'
  if (stage.status !== 'pending' && stage.status !== 'failed' && !isMobileReschedule) return { ok: false }

  const attemptNumber = stage.attemptNumber + 1
  // The previous token is NULL on a stage that has never been claimed, and
  // `= NULL` is never true in SQL — comparing it with `eq` would make every
  // first claim fail, so the untouched case compares with IS NULL instead.
  const tokenGuard =
    stage.attemptToken === null ? isNull(autoScheduleStages.attemptToken) : eq(autoScheduleStages.attemptToken, stage.attemptToken)
  const allowedStatuses = isMobileReschedule ? ['pending', 'failed', 'progress'] : ['pending', 'failed']
  const unclaimedMobileGuard = isMobileReschedule
    ? [
        sql`(${autoScheduleStages.submissionSnapshot} is null or ${autoScheduleStages.submissionSnapshot}->'execution' is null or ${autoScheduleStages.submissionSnapshot}->'execution' = 'null'::jsonb)`,
      ]
    : []

  const updated = await db
    .update(autoScheduleStages)
    .set({
      status: 'submitting',
      attemptToken,
      attemptNumber,
      ...(target ? { providerId: target.providerId, providerAccountId: target.accountId, providerOrganizationId: target.organizationId ?? null, bufferConnectionId: target.connectionId ?? null } : {}),
      ...(submission ? { submittedAt: submission.at, submissionSnapshot: submission.snapshot } : {}),
      ...(scheduledAt ? { scheduledAt } : {}),
      failureCode: null,
      failureMessage: null,
      updatedAt: new Date().toISOString(),
    })
    .where(and(eq(autoScheduleStages.id, stage.id), tokenGuard, inArray(autoScheduleStages.status, allowedStatuses), ...unclaimedMobileGuard))
    .returning()

  if (updated.length === 0) return { ok: false }
  return { ok: true, claim: attemptToken, attemptNumber }
}

/**
 * Append one FAILED attempt to the log.
 *
 * Called wherever a stage is marked failed or uncertain, and never on success —
 * the log answers "what went wrong on the way", so a clean attempt is not a
 * fact worth a row. The stage's own failure columns are cleared by the next
 * `claimStage`, which is exactly why this cannot live there.
 *
 * `uncertain` is recorded like any other failure because it is one from the
 * operator's side: the post may or may not exist, and that has to be visible
 * later. The distinct `failureCode` is what tells the two apart.
 */
async function recordFailedAttempt(
  db: DbConnection,
  queueId: string,
  kind: StageKind,
  attemptNumber: number,
  failureCode: string,
  failureMessage: string,
): Promise<void> {
  await db.insert(publicationAttempts).values({
    id: nanoid(),
    queueId,
    kind,
    attemptNumber,
    failureCode,
    failureMessage,
  })
}

/**
 * Dispatch the main post for one queue row.
 *
 * Locks the shared copy and writes the claim BEFORE calling the provider, so a
 * rejected dispatch can still be retried and an ambiguous one is recorded as
 * uncertain rather than lost.
 */
export async function startAutoMain(
  db: DbConnection,
  queueId: string,
  deps: {
    client: AutomateToolStageClient
    automateToolConfigured: boolean
    expectedRevision?: number
    scheduledAt: string
    target?: { providerId: string; accountId: string; organizationId?: string; scopeRevision?: number; connectionId?: string }
    now?: number
    nowIso?: () => string
  },
): Promise<StartResult> {
  const scheduledAt = normalizeFutureScheduledAt(deps.scheduledAt, deps.now)
  if (!scheduledAt) return { ok: false, error: 'Jadwal wajib berupa waktu ISO masa depan yang valid' }
  const row = await getQueueRow(db, queueId)
  if (!row) return { ok: false, error: 'Baris tidak ditemukan' }

  const [account] = await db.select().from(accounts).where(eq(accounts.id, row.accountId)).limit(1)
  const availability = availabilityForRow(
    {
      platform: row.platform,
      accountId: row.accountId,
      status: row.status,
      integrationId: account?.postnifyIntegrationId ?? null,
      connectionStatus: account?.postnifyStatus ?? null,
      integrationPlatform: account?.platform ?? null,
      providerId: account?.automateTool ?? 'postnify',
    },
    deps.automateToolConfigured,
  )
  if (!availability.ready) return { ok: false, error: availability.reason }

  // Missing affiliate links are refused before anything is locked: shipping a
  // direct catalog link in the comment would earn nobody commission.
  const links = await listPublicationLinks(db, row.contentId)
  const missing = links.filter((l) => l.missing)
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Link affiliate belum ada untuk: ${missing.map((m) => m.productName).join(', ')}`,
    }
  }

  const draft = await readDraft(db, row.contentId, deps.expectedRevision)
  if (!draft.ok) return { ok: false, error: draft.error }
  const reply = row.platform === 'threads' ? composeCommentBlocks(draft.commentBlocks, links, draft.commentText) : undefined
  if (row.platform === 'threads' && (!draft.caption.trim() || !reply?.trim())) return { ok: false, error: 'Caption dan balasan Threads wajib diisi' }
  if (row.platform === 'threads' && account?.automateTool !== 'buffer') return { ok: false, error: 'Posting Threads beserta balasan otomatis hanya tersedia melalui Buffer' }

  const mediaKeys = await contentMediaKeys(db, row.contentId)
  const target = deps.target ?? { providerId: account?.automateTool ?? 'postnify', accountId: String(account?.postnifyIntegrationId) }
  if (target.providerId !== account?.automateTool || target.accountId !== account?.postnifyIntegrationId) return { ok: false, error: 'Tujuan akun sudah berubah — muat ulang sebelum mengirim' }
  const nowIso = deps.nowIso ?? (() => new Date().toISOString())
  const submittedAt = nowIso()
  const submission = target.providerId === 'buffer' ? { at: submittedAt, snapshot: {
    version: 1 as const, caption: draft.caption, ...(reply ? { reply, publicationMode: 'threads_bundle' as const } : {}), mediaKeys, mediaUrls: mediaKeys.map(photoPublicUrl),
    draftRevision: draft.revision, providerId: target.providerId, channelId: target.accountId, organizationId: target.organizationId ?? null, ...('connectionId' in target ? { connectionId: target.connectionId } : {}),
  } } : undefined
  const claim = target.providerId === 'buffer' ? await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74291)`)
    const [connection] = target.connectionId ? await tx.select().from(bufferConnections).where(eq(bufferConnections.id, target.connectionId)) : []
    const scope = target.connectionId ? connection : await getEngineScope(tx as DbConnection, 'buffer')
    const [currentAccount] = await tx.select().from(accounts).where(eq(accounts.id, row.accountId))
    if (connection?.archivedAt || scope?.organizationId !== target.organizationId || ('scopeRevision' in target && scope?.revision !== target.scopeRevision) || (target.connectionId && currentAccount?.bufferConnectionId !== target.connectionId) || currentAccount?.postnifyIntegrationId !== target.accountId) return { ok: false }
    return claimStage(tx as DbConnection, queueId, 'main', nanoid(), target, submission, scheduledAt)
  }) : await claimStage(db, queueId, 'main', nanoid(), target, undefined, scheduledAt)
  if (!claim.ok) return { ok: false, error: 'Tahap ini sedang diproses atau sudah selesai' }

  let accepted = false
  try {
    const submitted = await deps.client.submitMain({
      accountId: target.accountId,
      caption: draft.caption,
      mediaKeys,
      scheduledAt,
      ...(reply ? { reply } : {}),
    })
    accepted = true

    await db
      .update(autoScheduleStages)
      .set({
        status: 'progress',
        method: 'auto',
        externalId: submitted.postId,
        failureCode: null,
        failureMessage: null,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(autoScheduleStages.queueId, queueId), eq(autoScheduleStages.kind, 'main'), eq(autoScheduleStages.attemptToken, claim.claim!), eq(autoScheduleStages.status, 'submitting')))
    await syncRowStatus(db, queueId, row.platform)

    return { ok: true, stage: 'progress', externalId: submitted.postId }
  } catch (error) {
    // `uncertain` means the request may have reached the provider. Calling that
    // a failure would invite a retry that duplicates a real post.
    const uncertain = accepted || (error as Error & { uncertain?: boolean }).uncertain === true
    const failureCode = uncertain ? 'uncertain_dispatch' : 'dispatch_failed'
    const failureMessage = error instanceof Error ? error.message : String(error)
    await db
      .update(autoScheduleStages)
      .set({
        status: uncertain ? 'unknown' : 'failed',
        failureCode,
        failureMessage,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(autoScheduleStages.queueId, queueId), eq(autoScheduleStages.kind, 'main'), eq(autoScheduleStages.attemptToken, claim.claim!), eq(autoScheduleStages.status, 'submitting')))
    // The claim already stamped the attempt number, so this is attempt N as the
    // engine saw it — not a fresh read that could race a retry.
    if (claim.attemptNumber !== undefined) {
      await recordFailedAttempt(db, queueId, 'main', claim.attemptNumber, failureCode, failureMessage)
    }
    await syncRowStatus(db, queueId, row.platform)

    return { ok: false, error: failureMessage, stage: uncertain ? 'unknown' : 'failed' }
  }
}

const wibClockFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
})

/**
 * Schedule the main post on a bound physical Android phone (`mobile-mcp`).
 *
 * Acquires a per-device transaction advisory lock and rejects overlapping
 * schedules within ±15 minutes on the same `deviceId` (across all platforms
 * and both account slots on that phone) before persisting the schedule for the
 * Windows Connector runner.
 */
export async function startMobileMcpMain(
  db: DbConnection,
  queueId: string,
  deps: {
    deviceSlot: AccountDeviceSlotSummary
    expectedRevision?: number
    scheduledAt: string
    now?: number
    nowIso?: () => string
    /** Set true when caller already opened a transaction so writes commit/rollback atomically together. */
    inTransaction?: boolean
    /** Set true when caller already acquired sorted per-device advisory locks in the same transaction. */
    skipDeviceLock?: boolean
  },
): Promise<StartResult> {
  const scheduledAt = normalizeFutureScheduledAt(deps.scheduledAt, deps.now)
  if (!scheduledAt) return { ok: false, error: 'Jadwal wajib berupa waktu ISO masa depan yang valid' }
  const row = await getQueueRow(db, queueId)
  if (!row) return { ok: false, error: 'Baris tidak ditemukan' }

  const [account] = await db.select().from(accounts).where(eq(accounts.id, row.accountId)).limit(1)
  if (!account || account.archivedAt) return { ok: false, error: 'Akun tujuan tidak tersedia atau belum ditautkan' }
  if (!isMobileMcpPlatform(row.platform)) {
    return { ok: false, error: `Platform ${row.platform} belum mendukung penjadwalan Mobile MCP` }
  }
  const brokenSession = getBrokenDeviceSlotIssue(deps.deviceSlot, row.platform)
  if (brokenSession) {
    return { ok: false, error: brokenSession.message }
  }

  const links = await listPublicationLinks(db, row.contentId)
  const missing = links.filter((l) => l.missing)
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Link affiliate belum ada untuk: ${missing.map((m) => m.productName).join(', ')}`,
    }
  }

  const draft = await readDraft(db, row.contentId, deps.expectedRevision)
  if (!draft.ok) return { ok: false, error: draft.error }
  if (!draft.caption.trim()) return { ok: false, error: 'Caption wajib diisi sebelum menjadwalkan' }

  const mediaKeys = await contentMediaKeys(db, row.contentId)
  if (mediaKeys.length === 0) return { ok: false, error: 'Media Content belum tersedia untuk diunggah' }
  if (mediaKeys.length > 1) {
    if (uploadKindFor(mediaKeys.map(mediaKindFor)) !== 'upload_photos') {
      return { ok: false, error: 'Carousel yang berisi video belum bisa diunggah lewat HP — terbitkan manual atau lewat Buffer' }
    }
    if (!(await listPhotoPhones(db)).has(photoPhoneKey(deps.deviceSlot.deviceId, row.platform))) {
      return { ok: false, error: MOBILE_CAROUSEL_UNSUPPORTED }
    }
  }

  await ensureStages(db, queueId, row.platform)

  const selfComment =
    row.platform === 'facebook'
      ? composeCommentBlocks(draft.commentBlocks, links, draft.commentText).trim()
      : ''

  const nowIso = deps.nowIso ?? (() => new Date().toISOString())
  const submittedAt = nowIso()
  const attemptToken = nanoid()
  const externalId = `mobile-mcp:${deps.deviceSlot.deviceId}:${attemptToken}`
  const snapshot: SubmissionSnapshot = {
    version: 1,
    publicationMode: 'mobile_device',
    caption: draft.caption,
    ...(selfComment ? { reply: selfComment } : {}),
    mediaKeys,
    mediaUrls: r2Configured() ? mediaKeys.map(photoPublicUrl) : mediaKeys.map(mediaProxyUrl),
    draftRevision: draft.revision,
    providerId: 'mobile-mcp',
    channelId: deps.deviceSlot.deviceId,
    organizationId: null,
    deviceId: deps.deviceSlot.deviceId,
    deviceSlotNumber: deps.deviceSlot.slotNumber,
    identityUsername: accountIdentityKey(account),
  }

  const executeLocked = async (tx: DbConnection): Promise<StartResult> => {
    if (!deps.skipDeviceLock) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`mobile-schedule-device:${deps.deviceSlot.deviceId}`}))`,
      )
    }

    const activeEntries = await listActiveDeviceScheduleEntries(tx, deps.deviceSlot.deviceId)
    const accountIdentity = accountIdentityKey(account)
    const conflict = findConflictingDeviceEntry(scheduledAt, activeEntries, row.id, {
      currentUsername: accountIdentity,
    })
    if (conflict) {
      const wibTime = wibClockFormatter.format(new Date(conflict.scheduledAt))
      const conflictHandle = conflict.accountUsername.replace(/^@+/, '')
      const sameAccount = normalizeUsername(conflict.accountUsername) === accountIdentity
      return {
        ok: false,
        error: sameAccount
          ? `Jadwal bentrok di ${deps.deviceSlot.deviceName} dengan @${conflictHandle} (${conflict.platform} · ${wibTime} WIB) — beri jeda minimal ${DEVICE_SCHEDULE_BUFFER_MINUTES} menit`
          : `Jadwal bentrok di ${deps.deviceSlot.deviceName} dengan blok 1 jam @${conflictHandle} (${conflict.platform} · ${wibTime} WIB) — pilih jam di luar blok ${DEVICE_ACCOUNT_BLOCK_MINUTES} menit akun tersebut`,
      }
    }

    const claim = await claimStage(
      tx,
      queueId,
      'main',
      attemptToken,
      { providerId: 'mobile-mcp', accountId: deps.deviceSlot.deviceId },
      { at: submittedAt, snapshot },
      scheduledAt,
    )
    if (!claim.ok) return { ok: false, error: 'Tahap ini sedang diproses atau sudah selesai' }

    await tx
      .update(autoScheduleStages)
      .set({
        status: 'progress',
        method: 'auto',
        externalId,
        failureCode: null,
        failureMessage: null,
        updatedAt: submittedAt,
      })
      .where(
        and(
          eq(autoScheduleStages.queueId, queueId),
          eq(autoScheduleStages.kind, 'main'),
          eq(autoScheduleStages.attemptToken, attemptToken),
          eq(autoScheduleStages.status, 'submitting'),
        ),
      )

    await syncRowStatus(tx, queueId, row.platform)
    return { ok: true, stage: 'progress', externalId }
  }

  return deps.inTransaction
    ? executeLocked(db)
    : db.transaction(async (transaction) => executeLocked(transaction as DbConnection))
}

/**
 * Schedule the standalone self-comment stage (`kind = 'comment'`) on a bound physical Android phone
 * (`mobile-mcp`) for an already-published Facebook or Instagram post.
 */
export async function startMobileMcpComment(
  db: DbConnection,
  queueId: string,
  deps: {
    deviceSlot: AccountDeviceSlotSummary
    expectedRevision?: number
    scheduledAt: string
    now?: number
    nowIso?: () => string
  },
): Promise<StartResult> {
  const scheduledAt = normalizeFutureScheduledAt(deps.scheduledAt, deps.now)
  if (!scheduledAt) return { ok: false, error: 'Jadwal wajib berupa waktu ISO masa depan yang valid' }
  const row = await getQueueRow(db, queueId)
  if (!row) return { ok: false, error: 'Baris tidak ditemukan' }

  const [account] = await db.select().from(accounts).where(eq(accounts.id, row.accountId)).limit(1)
  if (!account || account.archivedAt) return { ok: false, error: 'Akun tujuan tidak tersedia atau belum ditautkan' }
  if (row.platform !== 'facebook' && row.platform !== 'instagram') {
    return { ok: false, error: `Otomasi komentar HP hanya mendukung Facebook dan Instagram (bukan ${row.platform})` }
  }
  const brokenSession = getBrokenDeviceSlotIssue(deps.deviceSlot, row.platform)
  if (brokenSession) {
    return { ok: false, error: brokenSession.message }
  }

  await ensureStages(db, queueId, row.platform)
  const mainStage = await getStage(db, queueId, 'main')
  const [existingUnggahan] = await db
    .select({ id: unggahans.id, linkUpload: unggahans.linkUpload })
    .from(unggahans)
    .where(and(eq(unggahans.contentId, row.contentId), eq(unggahans.platform, row.platform)))
    .limit(1)

  if (mainStage?.status !== 'completed' && !existingUnggahan) {
    return { ok: false, error: 'Postingan utama belum selesai — jadwalkan atau selesaikan postingan utama dulu' }
  }
  const targetPostUrl =
    mainStage?.resultUrl?.trim() || row.publishedUrl?.trim() || existingUnggahan?.linkUpload?.trim() || ''
  if (!/^https?:\/\//i.test(targetPostUrl)) {
    return { ok: false, error: 'Postingan utama belum memiliki link untuk dikomentari' }
  }

  const links = await listPublicationLinks(db, row.contentId)
  const missing = links.filter((l) => l.missing)
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Link affiliate belum ada untuk: ${missing.map((m) => m.productName).join(', ')}`,
    }
  }

  const draft = await readDraft(db, row.contentId, deps.expectedRevision)
  if (!draft.ok) return { ok: false, error: draft.error }
  const selfComment = composeCommentBlocks(draft.commentBlocks, links, draft.commentText).trim()
  if (!selfComment) {
    return { ok: false, error: 'Isi Komentar terlebih dahulu sebelum menjadwalkan komentar otomatis' }
  }

  const existingCommentStage = await getStage(db, queueId, 'comment')
  if (!existingCommentStage) {
    const nowStamp = new Date().toISOString()
    await db
      .insert(autoScheduleStages)
      .values({
        id: nanoid(),
        queueId,
        kind: 'comment',
        status: 'pending',
        createdAt: nowStamp,
        updatedAt: nowStamp,
      })
      .onConflictDoNothing({
        target: [autoScheduleStages.queueId, autoScheduleStages.kind],
      })
  }

  const nowIso = deps.nowIso ?? (() => new Date().toISOString())
  const submittedAt = nowIso()
  const attemptToken = nanoid()
  const externalId = `mobile-mcp-comment:${deps.deviceSlot.deviceId}:${attemptToken}`
  const snapshot: SubmissionSnapshot = {
    version: 1,
    publicationMode: 'mobile_device',
    caption: draft.caption,
    reply: selfComment,
    mediaKeys: [],
    mediaUrls: [],
    draftRevision: draft.revision,
    providerId: 'mobile-mcp',
    channelId: deps.deviceSlot.deviceId,
    organizationId: null,
    deviceId: deps.deviceSlot.deviceId,
    deviceSlotNumber: deps.deviceSlot.slotNumber,
    identityUsername: accountIdentityKey(account),
  }

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`mobile-schedule-device:${deps.deviceSlot.deviceId}`}))`,
    )

    const activeEntries = await listActiveDeviceScheduleEntries(tx, deps.deviceSlot.deviceId)
    const accountIdentity = accountIdentityKey(account)
    const conflict = findConflictingDeviceEntry(scheduledAt, activeEntries, `comment:${row.id}`, {
      currentUsername: accountIdentity,
    })
    if (conflict) {
      const wibTime = wibClockFormatter.format(new Date(conflict.scheduledAt))
      const conflictHandle = conflict.accountUsername.replace(/^@+/, '')
      const sameAccount = normalizeUsername(conflict.accountUsername) === accountIdentity
      return {
        ok: false,
        error: sameAccount
          ? `Jadwal bentrok di ${deps.deviceSlot.deviceName} dengan @${conflictHandle} (${conflict.platform} · ${wibTime} WIB) — beri jeda minimal ${DEVICE_SCHEDULE_BUFFER_MINUTES} menit`
          : `Jadwal bentrok di ${deps.deviceSlot.deviceName} dengan blok 1 jam @${conflictHandle} (${conflict.platform} · ${wibTime} WIB) — pilih jam di luar blok ${DEVICE_ACCOUNT_BLOCK_MINUTES} menit akun tersebut`,
      }
    }

    const claim = await claimStage(
      tx,
      queueId,
      'comment',
      attemptToken,
      { providerId: 'mobile-mcp', accountId: deps.deviceSlot.deviceId },
      { at: submittedAt, snapshot },
      scheduledAt,
    )
    if (!claim.ok) return { ok: false, error: 'Tahap komentar ini sedang diproses atau sudah selesai' }

    await tx
      .update(autoScheduleStages)
      .set({
        status: 'progress',
        method: 'auto',
        externalId,
        failureCode: null,
        failureMessage: null,
        updatedAt: submittedAt,
      })
      .where(
        and(
          eq(autoScheduleStages.queueId, queueId),
          eq(autoScheduleStages.kind, 'comment'),
          eq(autoScheduleStages.attemptToken, attemptToken),
          eq(autoScheduleStages.status, 'submitting'),
        ),
      )

    await syncRowStatus(tx, queueId, row.platform)
    return { ok: true, stage: 'progress', externalId }
  })
}

export interface ReconcileResponse {
  kind: 'queued' | 'published' | 'failed'
  url: string | null
  publishedAt: string | null
  message?: string
  threadTexts?: string[]
}

/**
 * Fold a provider response into the stage.
 *
 * A published post with no URL stays in flight: creating the Unggahan without a
 * link would put a lie in /uploaded. A late response cannot overwrite a stage a
 * human has already recorded by hand.
 */
export async function reconcileFromResponse(
  db: DbConnection,
  queueId: string,
  response: ReconcileResponse,
): Promise<{ kind: 'completed' | 'progress' | 'failed' | 'unchanged' }> {
  const row = await getQueueRow(db, queueId)
  if (!row) return { kind: 'unchanged' }
  const stage = await getStage(db, queueId, 'main')
  if (!stage) return { kind: 'unchanged' }
  if (stage.status === 'completed' && stage.method === 'manual') return { kind: 'unchanged' }
  const [storedStage] = await db.select().from(autoScheduleStages).where(eq(autoScheduleStages.id, stage.id)).limit(1)
  const snapshot = storedStage?.submissionSnapshot
  if (snapshot?.publicationMode === 'threads_bundle') {
    const normalize = (value: string) => value.trim().replace(/\s+/g, ' ')
    const verified = response.threadTexts?.length === 2 && !!snapshot.reply && normalize(response.threadTexts[0]) === normalize(snapshot.caption) && normalize(response.threadTexts[1]) === normalize(snapshot.reply)
    if (response.kind === 'failed' || (response.kind === 'published' && !verified)) return { kind: 'progress' }
  }

  if (response.kind === 'failed') {
    const failureMessage = response.message ?? 'Automate Tools melaporkan kegagalan'
    await db
      .update(autoScheduleStages)
      .set({
        status: 'failed',
        failureCode: 'provider_failed',
        failureMessage,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(autoScheduleStages.id, stage.id))
    // This rejection arrives long after the claim, so the stage's own
    // attemptNumber is read back rather than carried through a function
    // boundary that may have been called for any of several dispatches.
    await recordFailedAttempt(
      db,
      queueId,
      'main',
      stage.attemptNumber,
      'provider_failed',
      failureMessage,
    )
    await syncRowStatus(db, queueId, row.platform)
    return { kind: 'failed' }
  }

  if (response.kind === 'queued') return { kind: 'progress' }
  if (!response.url) return { kind: 'progress' }

  await db
    .update(autoScheduleStages)
    .set({
      status: 'completed',
      method: 'auto',
      resultUrl: response.url,
      resultAt: response.publishedAt,
      timePrecision: response.publishedAt ? 'instant' : 'unknown',
      failureCode: null,
      failureMessage: null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(autoScheduleStages.id, stage.id))
  await syncRowStatus(db, queueId, row.platform)
  return { kind: 'completed' }
}

/** Recompute and store the row's legacy status from its stages. */
export async function syncRowStatus(db: DbConnection, queueId: string, platform: string): Promise<void> {
  const stages = await db.select().from(autoScheduleStages).where(eq(autoScheduleStages.queueId, queueId))
  const kinds = [...stagesForPlatform(platform)]
  // Instagram creates a `comment` stage only when a bundled or standalone mobile self-comment runs;
  // include active/failed/unknown/completed comment stages so failures are never masked as `completed`.
  if (
    platform === 'instagram' &&
    !kinds.includes('comment') &&
    stages.some(
      (s) => s.kind === 'comment' && s.status !== 'pending' && s.status !== 'not_applicable',
    )
  ) {
    kinds.push('comment')
  }
  const next = computeOverallStatus(
    kinds,
    stages.map((s) => ({ kind: s.kind as StageKind, status: s.status as never })),
  )
  await db
    .update(autoScheduleQueue)
    .set({ status: next, updatedAt: new Date().toISOString() })
    .where(eq(autoScheduleQueue.id, queueId))
}

/**
 * The shared copy as it stands right now.
 *
 * Nothing is frozen (2026-09-24). The draft is always editable, so the caption
 * that goes out is whatever is saved at the moment this stage is dispatched —
 * which means two platforms dispatched at different times can carry different
 * wording. That was precisely what freezing existed to prevent; the tradeoff is
 * accepted, and the caller still gets the revision guard so a concurrent edit is
 * reported rather than silently shipped.
 */
async function readDraft(
  db: DbConnection,
  contentId: string,
  expectedRevision?: number,
): Promise<({ ok: true } & Pick<typeof autoSchedulePublications.$inferSelect, 'caption' | 'commentText' | 'commentBlocks' | 'revision'>) | { ok: false; error: string }> {
  const [draft] = await db
    .select()
    .from(autoSchedulePublications)
    .where(eq(autoSchedulePublications.contentId, contentId))
    .limit(1)
  if (!draft) return { ok: false, error: 'Materi publikasi belum ada' }

  if (expectedRevision !== undefined && expectedRevision !== draft.revision) {
    return { ok: false, error: 'Materi publikasi sudah berubah — muat ulang lalu coba lagi' }
  }
  return { ok: true, caption: draft.caption, commentText: draft.commentText, commentBlocks: draft.commentBlocks, revision: draft.revision }
}

/** Keeps the row's stages in step after a manual change made elsewhere. */
export async function refreshRowStatus(db: DbConnection, queueId: string): Promise<void> {
  const [row] = await db.select().from(autoScheduleQueue).where(eq(autoScheduleQueue.id, queueId)).limit(1)
  if (!row) return
  await ensureStages(db, queueId, row.platform)
  await syncRowStatus(db, queueId, row.platform)
}
