import { and, asc, eq, inArray } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { autoScheduleStages } from '@/db/schema'
import { formatWibStamp } from './wib-time'
import { AUTO_SCHEDULE_PLATFORMS, type AutoSchedulePlatform } from './auto-schedule'
import type { AffiliatePlatform, PublicationSnapshot } from '@/db/schema'

/**
 * Per-stage progress for one Antrean Auto Schedule row.
 *
 * A queue row used to be a single status, which could not express the case this
 * feature is built around: the main post is out, but its self-comment is not.
 * Splitting the row into stages makes that state representable and gives each
 * stage its own URL, time, and retry — so retrying a failed comment can never
 * repost the main publication.
 */

export const STAGE_KINDS = ['main', 'comment', 'cart'] as const
export type StageKind = (typeof STAGE_KINDS)[number]

export const STAGE_STATUSES = [
  'pending',
  'submitting',
  'progress',
  'completed',
  'failed',
  'unknown',
  'not_applicable',
] as const
export type StageStatus = (typeof STAGE_STATUSES)[number]

export interface StageRecord {
  id: string
  queueId: string
  kind: StageKind
  status: StageStatus
  method: 'auto' | 'manual' | null
  resultUrl: string | null
  resultAt: string | null
  scheduledAt?: string | null
  timePrecision: 'instant' | 'date' | 'unknown' | null
  externalId: string | null
  attemptToken: string | null
  attemptNumber: number
  failureCode: string | null
  failureMessage: string | null
  cartConfirmed: boolean | null
  providerId?: string | null
  failureScreenshotKey?: string | null
  updatedAt?: string | null
  deviceId?: string | null
  deviceSlotNumber?: 1 | 2 | null
}

/**
 * The stages one target platform goes through.
 *
 * Shopee is a SINGLE-step target. Its cart used to be a stage of its own, but
 * that was a step nobody could ever take alone: the cart is asserted in the same
 * recording as the main post, and closing the main post closes the cart with it
 * (see `recordManualStage`). Showing it as a step promised a second action that
 * never existed — so the cart is now only what it always really was, a
 * precondition OF the main post (ADR-0026). Threads bundles root and reply
 * into its main publication; Facebook keeps the post-then-comment pair.
 */
export function stagesForPlatform(platform: string): StageKind[] {
  return platform === 'shopee' || platform === 'threads' || platform === 'instagram' || platform === 'tiktok'
    ? ['main']
    : ['main', 'comment']
}

export async function listStages(db: DbConnection, queueIds: string[]): Promise<StageRecord[]> {
  if (queueIds.length === 0) return []
  const rows = await db
    .select()
    .from(autoScheduleStages)
    .where(inArray(autoScheduleStages.queueId, queueIds))
    .orderBy(asc(autoScheduleStages.createdAt))
  return rows.map(toStage)
}

export async function getStage(
  db: DbConnection,
  queueId: string,
  kind: StageKind,
): Promise<StageRecord | null> {
  const [row] = await db
    .select()
    .from(autoScheduleStages)
    .where(and(eq(autoScheduleStages.queueId, queueId), eq(autoScheduleStages.kind, kind)))
    .limit(1)
  return row ? toStage(row) : null
}

/**
 * Create the stages a queue row needs, once.
 *
 * Idempotent by design: it is called from read paths too, so a row created by
 * an older build still gains its stages instead of looking like brand-new work.
 */
export async function ensureStages(db: DbConnection, queueId: string, platform: string): Promise<StageRecord[]> {
  const stages = await ensureStagesForRows(db, [{ id: queueId, platform }])
  const order = stagesForPlatform(platform)
  return stages.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
}

/** Batch legacy repair: existing stages are read once and never overwritten. */
export async function ensureStagesForRows(
  db: DbConnection,
  rows: readonly { id: string; platform: string }[],
): Promise<StageRecord[]> {
  if (rows.length === 0) return []
  const queueIds = [...new Set(rows.map((row) => row.id))]
  const existing = await listStages(db, queueIds)
  const have = new Set(existing.map((stage) => `${stage.queueId}:${stage.kind}`))
  const now = new Date().toISOString()
  const missing = rows.flatMap((row) => stagesForPlatform(row.platform).flatMap((kind) => {
    const key = `${row.id}:${kind}`
    if (have.has(key)) return []
    have.add(key)
    return [{ id: nanoid(), queueId: row.id, kind, status: 'pending', createdAt: now, updatedAt: now }]
  }))
  if (missing.length === 0) return existing
  await db.insert(autoScheduleStages).values(missing).onConflictDoNothing({
    target: [autoScheduleStages.queueId, autoScheduleStages.kind],
  })
  // Read back the winning rows when another request inserted concurrently.
  return listStages(db, queueIds)
}

/**
 * Stages in the order a person reads them, not the order the DB returned them.
 *
 * `createdAt` alone is not a stable sort for rows written in the same
 * millisecond, so the platform's own order is applied explicitly — a Stepper
 * that reordered its steps between page loads would be unreadable.
 */
export async function listStagesInOrder(
  db: DbConnection,
  queueId: string,
  platform: string,
): Promise<StageRecord[]> {
  const stages = await listStages(db, [queueId])
  const order = stagesForPlatform(platform)
  return [...stages].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
}

/**
 * Derive the one label a person sees for a target.
 *
 * Computed from the stages rather than stored, so it cannot disagree with them.
 * A partially finished target must never read as "done": that is exactly the
 * bug the single-status model had.
 *
 * Takes no platform: which stages apply is what `stagesForPlatform` already
 * decided when the stages were created, so a label that re-derived it from the
 * platform could only ever disagree with the rows it is describing.
 */
export function overallLabel(stages: Array<{ kind: StageKind; status: StageStatus }>, platform?: string): {
  label: string
  tone: 'idle' | 'working' | 'partial' | 'done' | 'failed' | 'unknown'
} {
  // A `cart` stage can still be present on rows written before Shopee became a
  // single-step target. It is never a step of its own, so it is filtered out for
  // every platform — otherwise such a row would need a cart nobody can record.
  // Instagram normally has only `main`, but bundled/standalone mobile self-comments
  // materialize a `comment` stage; include non-pending/non-NA Instagram comment stages
  // so failed or uncertain self-comments surface instead of showing green "Selesai".
  const relevant = stages.filter(
    (s) =>
      s.kind !== 'cart' &&
      (!platform ||
        stagesForPlatform(platform).includes(s.kind) ||
        (platform === 'instagram' &&
          s.kind === 'comment' &&
          s.status !== 'pending' &&
          s.status !== 'not_applicable')),
  )
  const applicable = relevant.filter((s) => s.status !== 'not_applicable')

  if (applicable.some((s) => s.status === 'unknown')) {
    return { label: 'Perlu diperiksa', tone: 'unknown' }
  }
  if (applicable.length > 0 && applicable.every((s) => s.status === 'completed')) {
    return { label: 'Selesai', tone: 'done' }
  }
  if (applicable.some((s) => s.status === 'submitting' || s.status === 'progress')) {
    return { label: 'Diproses', tone: 'working' }
  }
  if (applicable.some((s) => s.status === 'failed')) {
    const main = applicable.find((s) => s.kind === 'main')
    const failedMain = main?.status === 'failed'
    return {
      label: failedMain ? 'Postingan gagal' : 'Komentar gagal',
      tone: 'failed',
    }
  }
  const main = applicable.find((s) => s.kind === 'main')
  if (main?.status === 'completed') {
    return { label: 'Postingan berhasil · komentar menunggu', tone: 'partial' }
  }
  return { label: 'Belum mulai', tone: 'idle' }
}

/**
 * Which is the first stage not yet finished — the one a Stepper should open.
 *
 * Derived rather than clicked: letting a click set this would make every earlier
 * step render as completed, including ones the engine never accepted.
 */
export function activeStepIndex(stages: StageRecord[], platform: string): number {
  const kinds = stagesForPlatform(platform)
  for (let i = 0; i < kinds.length; i += 1) {
    const stage = stages.find((s) => s.kind === kinds[i])
    if (!stage) return i + 1
    if (stage.status !== 'completed') return i + 1
  }
  return kinds.length
}

/** Distinguishes a stage that can be retried from one whose outcome is unsettled. */
export function isSettled(status: StageStatus): boolean {
  return status === 'completed' || status === 'not_applicable'
}

export function isSchedulablePlatform(platform: string): platform is AutoSchedulePlatform {
  return (AUTO_SCHEDULE_PLATFORMS as readonly string[]).includes(platform)
}

/**
 * Mark a timeline impossible to repair automatically.
 *
 * Used when a stage's `resultAt` cannot be known — the alternative would be to
 * invent midnight for a row that only ever recorded a day.
 */
export function hasUnknownTiming(stage: StageRecord): boolean {
  return stage.status === 'completed' && stage.timePrecision === 'unknown'
}

export interface SnapshotProduct {
  productId: string | null
  productName: string
  affiliatePlatform: string
  affiliateAccountId: string | null
  affiliateUrl: string
}

/** Read the frozen snapshot back with its shape validated, not cast. */
export function parseSnapshot(value: unknown): PublicationSnapshot | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.caption !== 'string' || typeof raw.commentText !== 'string') return null
  const products = Array.isArray(raw.products) ? raw.products : []
  return {
    caption: raw.caption,
    commentText: raw.commentText,
    products: products.map((entry) => {
      const item = (entry ?? {}) as Record<string, unknown>
      return {
        productId: typeof item.productId === 'string' ? item.productId : null,
        productName: typeof item.productName === 'string' ? item.productName : '',
        affiliatePlatform:
          item.affiliatePlatform === 'tiktok' ? 'tiktok' : ('shopee' as AffiliatePlatform),
        affiliateAccountId: typeof item.affiliateAccountId === 'string' ? item.affiliateAccountId : null,
        affiliateUrl: typeof item.affiliateUrl === 'string' ? item.affiliateUrl : '',
      }
    }),
    mediaKeys: Array.isArray(raw.mediaKeys) ? raw.mediaKeys.filter((k): k is string => typeof k === 'string') : [],
    revision: typeof raw.revision === 'number' ? raw.revision : 0,
  }
}

function toStage(row: typeof autoScheduleStages.$inferSelect): StageRecord {
  return {
    id: row.id,
    queueId: row.queueId,
    kind: row.kind as StageKind,
    status: row.status as StageStatus,
    method: (row.method as 'auto' | 'manual' | null) ?? null,
    resultUrl: row.resultUrl,
    resultAt: row.resultAt,
    scheduledAt: row.scheduledAt,
    timePrecision: (row.timePrecision as 'instant' | 'date' | 'unknown' | null) ?? null,
    externalId: row.externalId,
    attemptToken: row.attemptToken,
    attemptNumber: row.attemptNumber,
    failureCode: row.failureCode,
    failureMessage: row.failureMessage,
    cartConfirmed: row.cartConfirmed,
    providerId: row.providerId ?? null,
    failureScreenshotKey: row.submissionSnapshot?.lastFailureScreenshotKey ?? null,
    updatedAt: row.updatedAt ?? null,
    deviceId: row.submissionSnapshot?.deviceId ?? row.providerAccountId ?? null,
    deviceSlotNumber: row.submissionSnapshot?.deviceSlotNumber ?? null,
  }
}

/**
 * The three things a step can be, derived from its stage.
 *
 * Pure and here rather than inside `auto-schedule-publication.tsx` for the same
 * reason the rest of this module exists: the test run is `node` over
 * `tests/**\/*.test.ts`, so a rule that lives in a client component cannot be
 * tested at all. The failed-vs-manual distinction below is exactly the kind of
 * rule that must not drift.
 *
 * `failed` is true ONLY for an automatic dispatch that failed. A manual
 * recording that failed is the operator's own input to correct, and telling
 * them to "coba lagi" would point at the wrong action — so it keeps the
 * ordinary rendering and states its reason in the subtitle.
 */
export function stepState(
  stage: Pick<StageRecord, 'status' | 'method'> | undefined,
  isLast: boolean,
): { completed: boolean; loading: boolean; failed: boolean; isLast: boolean } {
  return {
    completed: stage?.status === 'completed',
    loading: stage?.status === 'submitting' || stage?.status === 'progress',
    failed: stage?.status === 'failed' && stage.method === 'auto',
    isLast,
  }
}

/**
 * The fewest characters a caption or Komentar may hold, once it holds any.
 *
 * Requested 2026-09-27. Five is not a claim about good writing — it is the
 * line past which a value stops being an accident: a cleared field, a stray
 * space, or the letter left behind by a mis-click are all shorter, and all of
 * them destroy work the operator had already done.
 */
export const MIN_DRAFT_LENGTH = 5

/**
 * What is wrong with a draft field, or null when it is fine.
 *
 * The rule is deliberately NOT "must not be empty": a Content may legitimately
 * be opened before anything is written, and demanding text on first sight
 * blocks the one thing the panel is for. What is refused is going BACKWARDS —
 * emptying a field that already held something, or trimming it below the floor.
 * So a blank field on a fresh draft is fine, and a blank field on a filled one
 * is not.
 *
 * `hadText` is the server's copy, so it is the last state the operator
 * acknowledged rather than whatever is in the box right now — asking "was this
 * ever filled?" against the field's own value could never tell a fresh draft
 * from a cleared one.
 *
 * The reason is returned rather than a boolean so the field can say which of
 * the two failures it is; a single "wajib diisi" would send someone looking for
 * a field they had just emptied on purpose.
 */
export function draftFieldProblem(
  value: string,
  hadText: string,
): 'kosong' | 'terlalu pendek' | null {
  const trimmed = value.trim()
  if (trimmed === '') return hadText.trim() === '' ? null : 'kosong'
  return trimmed.length < MIN_DRAFT_LENGTH ? 'terlalu pendek' : null
}

/** The sentence each failure shows under the field. */
export const DRAFT_FIELD_MESSAGE: Record<'kosong' | 'terlalu pendek', string> = {
  kosong: 'Tidak boleh dikosongkan setelah diisi',
  'terlalu pendek': `Minimal ${MIN_DRAFT_LENGTH} karakter`,
}

/**
 * Why one stage's Post button is inert, or null when it is usable.
 *
 * One function for BOTH stages, because the wording rules are the same shape
 * and the two used to disagree: the Posting step read `captionReady` alone, so
 * a finished caption lit its button while the comment was still empty
 * (reported 2026-09-27).
 *
 * The vocabulary the operator asked for, in this order:
 *
 * | Caption | Komentar | Pesan                      |
 * |---------|----------|----------------------------|
 * | kosong  | kosong   | Isi Caption & Komentar dulu |
 * | kosong  | isi      | Isi Caption dulu           |
 * | isi     | kosong   | Isi Komentar dulu           |
 * | isi     | isi      | (buka)                     |
 *
 * Naming BOTH when only one is missing was the other option offered and turned
 * down: the caption is a long text field an operator can see at a glance, so
 * telling them to fill a field they already filled reads as the button being
 * broken. Each sentence names only what is actually missing.
 *
 * For the Comment stage the ORDER of work comes first — there is nothing to
 * comment on until the post is out ("Lakukan Posting Dulu"), which is the same
 * precondition `recordManualStage` enforces server-side.
 *
 * `isTwoStage` is the caller's answer to "does this platform owe a comment at
 * all?" — Shopee does not (CONTEXT.md: product goes in the cart instead), and
 * asking it for a comment would name a field that does not exist on its row.
 *
 * The text is in Indonesian because it is UI copy the operator reads; the code
 * around it is English. It lives here rather than in the component because a
 * rule inside a client component cannot be reached by this repo's test run.
 */
export function stageBlockedReason(
  kind: StageKind,
  facts: { captionReady: boolean; commentReady: boolean; mainCompleted: boolean; isTwoStage: boolean },
): string | null {
  const { captionReady, commentReady, mainCompleted, isTwoStage } = facts
  if (kind === 'comment') {
    if (!mainCompleted) return 'Lakukan Posting Dulu'
    if (!commentReady) return 'Isi Komentar dulu'
    return null
  }
  // The Posting step. Both halves are named ONLY when both are missing, so a
  // filled caption never appears in a sentence telling the operator to fill it.
  // A one-stage platform (Shopee) has no Komentar, so the pair reduces to the
  // caption alone — the rule it has always had, and it never hears the word
  // "Komentar" for a field its row does not have.
  const missingCaption = !captionReady
  const missingComment = isTwoStage && !commentReady
  if (missingCaption && missingComment) return 'Isi Caption & Komentar dulu'
  if (missingCaption) return 'Isi Caption dulu'
  if (missingComment) return 'Isi Komentar dulu'
  return null
}

/**
 * The subtitle for the step of a row with NO queue row that is NOT yet done.
 *
 * Such a row has no stage records at all: the only facts are the Unggahan (the
 * main post went out) and whether the Akun that posted it is archived. So a
 * second step can only ever be reported as still owed.
 *
 * "Menunggu" is the WRONG word when the Akun is retired — nothing is coming,
 * because the identity that would do the work no longer exists. This is the
 * 002-C case: its Threads Akun was archived 2026-09-04, before the Content's
 * TikTok Unggahan was recorded on 2026-09-21, so no queue row was ever built
 * and the comment step has no button at all. Saying "waiting" there promises a
 * turn that will never come.
 *
 * Returns the text, not a state the caller maps again: one function, one
 * wording, and the exact string the operator reads is what the test pins. It
 * lives here rather than in the component because a rule inside a client
 * component cannot be reached by this repo's test run.
 */
export function blockedStepSubtitle(accountArchived: boolean): string {
  return accountArchived ? 'Tidak bisa dilanjutkan — akunnya sudah diarsipkan' : 'Menunggu'
}

/**
 * The subtitle for a step whose work is DONE, on a row with no queue row.
 *
 * Only the Unggahan is known here. It renders through `formatWibStamp`, the one
 * formatter the panel's completed steps share, so a row that finished outside
 * the queue reads exactly like one that finished through it — before, this
 * printed a short month ("19 Sep 2026") where the queue rows printed a long one,
 * and dropped the clock entirely on records stored as a bare day (reported
 * 2026-09-27).
 *
 * The Akun's archived state is deliberately NOT mentioned: the step is done, so
 * the retired identity is history rather than a problem. It stays visible on the
 * row above, which is where a blocked step needs it.
 */
export function doneStepSubtitle(uploadedAt: string): string {
  return formatWibStamp(uploadedAt)
}
