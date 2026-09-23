import { and, eq, isNull } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { accounts, autoSchedulePublications, autoScheduleQueue, autoScheduleStages } from '@/db/schema'
import { API_SERVABLE_PLATFORMS } from './auto-schedule'
import { getQueueRow } from './api-auto-schedule'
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
    | 'engine_unconfigured'
    | 'platform_unsupported'
    | 'account_unlinked'
    | 'connection_unverified'
    | 'account_mismatch'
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
export const COMMENT_AUTOMATION_SUPPORTED = false

export function availabilityForRow(row: AvailabilityRow, engineConfigured: boolean): AutoAvailability {
  if (!engineConfigured) {
    return {
      ready: false,
      supportedStages: 'none',
      reasonCode: 'engine_unconfigured',
      reason: 'Mesin posting belum dikonfigurasi (POSTNIFY_API_KEY)',
    }
  }
  if (!(API_SERVABLE_PLATFORMS as readonly string[]).includes(row.platform)) {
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
  // to post either (CONTEXT.md, Status Koneksi Mesin).
  if (row.connectionStatus !== 'connected') {
    return {
      ready: false,
      supportedStages: 'none',
      reasonCode: 'connection_unverified',
      reason:
        row.connectionStatus === 'broken'
          ? 'Koneksi akun terputus — sambungkan ulang di registry Akun'
          : 'Koneksi akun belum pernah diperiksa',
    }
  }
  if (!COMMENT_AUTOMATION_SUPPORTED) {
    return {
      ready: true,
      supportedStages: 'main',
      reasonCode: 'comment_unsupported',
      reason: 'Postingan utama otomatis tersedia; komentar perlu dicatat manual',
    }
  }
  return { ready: true, supportedStages: 'main_and_comment', reasonCode: 'ready', reason: 'Siap diposting' }
}

/** The slice of a publishing engine this module needs. */
export interface PostnifyStageClient {
  submitMain(input: {
    integrationId: string
    caption: string
    mediaKeys: string[]
    scheduledAt: string
  }): Promise<{ kind: 'accepted'; postId: string }>
  fetchState(postId: string): Promise<{ state: string; releaseURL: string | null; publishedAt: string | null } | null>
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
): Promise<{ ok: boolean; claim?: string; attemptNumber?: number }> {
  const stage = await getStage(db, queueId, kind)
  if (!stage) return { ok: false }
  if (stage.status !== 'pending' && stage.status !== 'failed') return { ok: false }

  const attemptNumber = stage.attemptNumber + 1
  // The previous token is NULL on a stage that has never been claimed, and
  // `= NULL` is never true in SQL — comparing it with `eq` would make every
  // first claim fail, so the untouched case compares with IS NULL instead.
  const tokenGuard =
    stage.attemptToken === null ? isNull(autoScheduleStages.attemptToken) : eq(autoScheduleStages.attemptToken, stage.attemptToken)

  const updated = await db
    .update(autoScheduleStages)
    .set({
      status: 'submitting',
      attemptToken,
      attemptNumber,
      failureCode: null,
      failureMessage: null,
      updatedAt: new Date().toISOString(),
    })
    .where(and(eq(autoScheduleStages.id, stage.id), tokenGuard))
    .returning()

  if (updated.length === 0) return { ok: false }
  return { ok: true, claim: attemptToken, attemptNumber }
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
    client: PostnifyStageClient
    engineConfigured: boolean
    expectedRevision?: number
    nowIso?: () => string
  },
): Promise<StartResult> {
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
    },
    deps.engineConfigured,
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

  const locked = await lockDraft(db, row.contentId, deps.expectedRevision)
  if (!locked.ok) return { ok: false, error: locked.error }

  const claim = await claimStage(db, queueId, 'main')
  if (!claim.ok) return { ok: false, error: 'Tahap ini sedang diproses atau sudah selesai' }

  const nowIso = deps.nowIso ?? (() => new Date().toISOString())
  try {
    const submitted = await deps.client.submitMain({
      integrationId: String(account?.postnifyIntegrationId),
      caption: locked.caption,
      mediaKeys: [],
      scheduledAt: nowIso(),
    })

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
      .where(and(eq(autoScheduleStages.queueId, queueId), eq(autoScheduleStages.kind, 'main')))
    await syncRowStatus(db, queueId, row.platform)

    return { ok: true, stage: 'progress', externalId: submitted.postId }
  } catch (error) {
    // `uncertain` means the request may have reached the provider. Calling that
    // a failure would invite a retry that duplicates a real post.
    const uncertain = (error as Error & { uncertain?: boolean }).uncertain === true
    await db
      .update(autoScheduleStages)
      .set({
        status: uncertain ? 'unknown' : 'failed',
        failureCode: uncertain ? 'uncertain_dispatch' : 'dispatch_failed',
        failureMessage: error instanceof Error ? error.message : String(error),
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(autoScheduleStages.queueId, queueId), eq(autoScheduleStages.kind, 'main')))
    await syncRowStatus(db, queueId, row.platform)

    return { ok: false, error: error instanceof Error ? error.message : String(error), stage: uncertain ? 'unknown' : 'failed' }
  }
}

export interface ReconcileResponse {
  kind: 'queued' | 'published' | 'failed'
  url: string | null
  publishedAt: string | null
  message?: string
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

  if (response.kind === 'failed') {
    await db
      .update(autoScheduleStages)
      .set({
        status: 'failed',
        failureCode: 'provider_failed',
        failureMessage: response.message ?? 'Mesin posting melaporkan kegagalan',
        updatedAt: new Date().toISOString(),
      })
      .where(eq(autoScheduleStages.id, stage.id))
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
  const next = computeOverallStatus(
    stagesForPlatform(platform),
    stages.map((s) => ({ kind: s.kind as StageKind, status: s.status as never })),
  )
  await db
    .update(autoScheduleQueue)
    .set({ status: next, updatedAt: new Date().toISOString() })
    .where(eq(autoScheduleQueue.id, queueId))
}

/**
 * Freeze the shared copy, once.
 *
 * Returns the caption to send so the caller cannot accidentally use an unlocked
 * draft that a concurrent editor just changed.
 */
async function lockDraft(
  db: DbConnection,
  contentId: string,
  expectedRevision?: number,
): Promise<{ ok: true; caption: string } | { ok: false; error: string }> {
  const [draft] = await db
    .select()
    .from(autoSchedulePublications)
    .where(eq(autoSchedulePublications.contentId, contentId))
    .limit(1)
  if (!draft) return { ok: false, error: 'Materi publikasi belum ada' }

  if (!draft.lockedAt) {
    if (expectedRevision !== undefined && expectedRevision !== draft.revision) {
      return { ok: false, error: 'Materi publikasi sudah berubah — muat ulang lalu coba lagi' }
    }
    const links = await listPublicationLinks(db, contentId)
    const lockedAt = new Date().toISOString()
    await db
      .update(autoSchedulePublications)
      .set({
        lockedAt,
        snapshot: {
          caption: draft.caption,
          commentText: composeCommentBlocks(
            draft.commentBlocks,
            links.filter((l) => !l.missing),
            draft.commentText,
          ),
          products: links
            .filter((l) => !l.missing)
            .map((l) => ({
              productId: l.productId,
              productName: l.productName,
              affiliatePlatform: 'shopee' as const,
              affiliateAccountId: l.affiliateAccountId,
              affiliateUrl: l.affiliateUrl,
            })),
          mediaKeys: [],
          revision: draft.revision,
        },
        updatedAt: lockedAt,
      })
      .where(eq(autoSchedulePublications.id, draft.id))
  }
  return { ok: true, caption: draft.caption }
}

/** Keeps the row's stages in step after a manual change made elsewhere. */
export async function refreshRowStatus(db: DbConnection, queueId: string): Promise<void> {
  const [row] = await db.select().from(autoScheduleQueue).where(eq(autoScheduleQueue.id, queueId)).limit(1)
  if (!row) return
  await ensureStages(db, queueId, row.platform)
  await syncRowStatus(db, queueId, row.platform)
}
