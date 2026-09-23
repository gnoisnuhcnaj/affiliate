import { and, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  unggahans,
  type PublicationSnapshot,
} from '@/db/schema'
import { createUnggahan, detectPlatform, updateUnggahan, validateUnggahan } from './api-unggahan'
import { getQueueRow } from './api-auto-schedule'
import { composeCommentBlocks, listPublicationLinks } from './publication-draft'
import { syncRowStatus } from './publication-dispatch'
import { ensureStages, stagesForPlatform, type StageKind } from './publication-stages'
import { parseManualTime } from './wib-time'

/**
 * Manual recording of one stage (CONTEXT.md, Lapor Manual).
 *
 * Staff upload by hand and then record what happened; this never publishes
 * anything. Two rules make it safe to call repeatedly:
 *
 *  - a stage is corrected in place, so fixing a mistyped URL cannot leave a
 *    second publication beside the wrong one;
 *  - the shared copy is locked on the FIRST successfully recorded stage, and
 *    later platforms then publish from that same frozen snapshot.
 */

export interface ManualStageInput {
  kind: StageKind
  url: string
  /** `datetime-local` value or a bare date for legacy rows. Required. */
  publishedAtInput: string
  /** Draft revision, required for the first record that locks the copy. */
  expectedRevision?: number
  /** Shopee only — staff assert every product is in the cart. */
  cartConfirmed?: boolean
  picMemberId?: string | null
  notes?: string
}

export interface ManualStageResult {
  queueId: string
  kind: StageKind
  status: string
  unggahanId: string | null
  lockedAt: string | null
}

function requireHttps(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return 'Link wajib diisi'
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return 'Link tidak valid'
  }
  // Anything but https would let a pasted javascript: or data: URL through.
  if (parsed.protocol !== 'https:') return 'Link harus berupa https'
  return null
}

export async function recordManualStage(
  db: DbConnection,
  queueId: string,
  input: ManualStageInput,
): Promise<ManualStageResult> {
  const row = await getQueueRow(db, queueId)
  if (!row) throw new Error('Baris tidak ditemukan')

  const kinds = stagesForPlatform(row.platform)
  if (!kinds.includes(input.kind)) {
    throw new Error(`Tahap ${input.kind} tidak berlaku untuk ${row.platform}`)
  }

  const invalidUrl = requireHttps(input.url)
  if (invalidUrl) throw new Error(invalidUrl)

  // The link must belong to the platform this row is about, else a TikTok URL
  // could be recorded as a Threads publication. Applied to BOTH stages: the
  // main post and its self-comment go out through the same identity, so a
  // comment link from another platform is the same lie. Unrecognized hosts
  // (shorteners like shp.ee/bit.ly) pass so staff's link still lands — the
  // gate rejects only what clearly belongs elsewhere.
  const detected = detectPlatform(input.url)
  if (detected !== null && detected !== row.platform) {
    throw new Error(`Link harus berasal dari ${row.platform}`)
  }

  const time = parseManualTime(input.publishedAtInput)
  // Refused rather than defaulted to "now": a wrong recorded time silently
  // rewrote history, and the whole point of the field is what actually went out.
  if (!time) throw new Error('Tanggal dan jam posting wajib diisi')

  await ensureStages(db, queueId, row.platform)

  const stages = await db
    .select()
    .from(autoScheduleStages)
    .where(eq(autoScheduleStages.queueId, queueId))
  const main = stages.find((s) => s.kind === 'main')
  const target = stages.find((s) => s.kind === input.kind)
  if (!target) throw new Error('Tahap tidak ditemukan')

  if (input.kind === 'comment') {
    if (main?.status !== 'completed') {
      throw new Error('Postingan utama belum selesai — catat postingan utama dulu')
    }
    if (main.resultAt && Date.parse(time.iso) < Date.parse(main.resultAt)) {
      throw new Error('Komentar tidak boleh lebih awal dari postingan utama')
    }
  }

  // Shopee's cart is a precondition OF its main post, not a stage of its own, so
  // the confirmation rides along with the main recording rather than being
  // recorded separately (ADR-0026).
  if (row.platform === 'shopee' && input.kind === 'main' && input.cartConfirmed !== true) {
    throw new Error('Konfirmasi dulu bahwa semua produk sudah masuk keranjang')
  }

  // Freeze the copy if this is the first stage being recorded. The snapshot is
  // taken BEFORE the write so a failure here cannot leave a locked draft whose
  // snapshot never arrived.
  const locked = await lockDraftIfNeeded(db, row.contentId, input.expectedRevision)

  if (input.kind === 'main') {
    const invalidUnggahan = validateUnggahan({
      platform: row.platform,
      linkUpload: input.url.trim(),
      productIds: row.productIds,
      contentId: row.contentId,
      socialAccountId: row.accountId,
    })
    if (invalidUnggahan) throw new Error(invalidUnggahan)
  }

  let unggahanId: string | null = null
  if (input.kind === 'main') {
    unggahanId = row.unggahanId
    const caption = locked?.caption ?? row.caption
    if (unggahanId) {
      await updateUnggahan(db, unggahanId, {
        linkUpload: input.url.trim(),
        uploadedAt: time.iso,
        caption,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.picMemberId ? { picMemberId: input.picMemberId } : {}),
      })
    } else {
      unggahanId = await createUnggahan(db, {
        contentId: row.contentId,
        platform: row.platform,
        socialAccountId: row.accountId,
        linkUpload: input.url.trim(),
        uploadedAt: time.iso,
        caption,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.picMemberId ? { picMemberId: input.picMemberId } : {}),
        productIds: row.productIds,
      })
    }

    // The row's own mirror stays in step: the queue still answers "is the main
    // post out" for callers that have not moved to stages yet.
    await db
      .update(autoScheduleQueue)
      .set({ unggahanId, publishedUrl: input.url.trim(), updatedAt: new Date().toISOString() })
      .where(eq(autoScheduleQueue.id, queueId))
  }

  await db
    .update(autoScheduleStages)
    .set({
      status: 'completed',
      method: 'manual',
      resultUrl: input.url.trim(),
      resultAt: time.iso,
      timePrecision: time.precision,
      failureCode: null,
      failureMessage: null,
      ...(row.platform === 'shopee' && input.kind === 'main' ? { cartConfirmed: true } : {}),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(autoScheduleStages.id, target.id))

  // A legacy Shopee row still carries a cart stage from before Shopee became a
  // single-step target. The main recording has always closed it, and must keep
  // doing so: otherwise such a row keeps a stage that can never be completed by
  // anyone, and reads as outstanding work forever.
  if (row.platform === 'shopee' && input.kind === 'main' && input.cartConfirmed === true) {
    const cart = stages.find((s) => s.kind === 'cart')
    if (cart && cart.status !== 'completed') {
      await db
        .update(autoScheduleStages)
        .set({ status: 'completed', method: 'manual', cartConfirmed: true, updatedAt: new Date().toISOString() })
        .where(eq(autoScheduleStages.id, cart.id))
    }
  }

  // The row's status is a mirror of its stages, so it is recomputed after every
  // recording — including the cart closed just above. Without this a fully
  // recorded target keeps reading 'pending', and the queue's counters claim work
  // that is already done.
  await syncRowStatus(db, queueId, row.platform)

  return {
    queueId,
    kind: input.kind,
    status: 'completed',
    unggahanId,
    lockedAt: locked?.lockedAt ?? null,
  }
}

/**
 * Freeze the shared copy the first time any stage is recorded.
 *
 * Only succeeds when the draft is not already locked and, when a revision is
 * supplied, when that revision is still current — so a stale editor cannot
 * lock a copy the operator never saw.
 */
async function lockDraftIfNeeded(
  db: DbConnection,
  contentId: string,
  expectedRevision?: number,
): Promise<{ caption: string; lockedAt: string } | null> {
  const [draft] = await db
    .select()
    .from(autoSchedulePublications)
    .where(eq(autoSchedulePublications.contentId, contentId))
    .limit(1)
  if (!draft) return null
  if (draft.lockedAt) return { caption: draft.caption, lockedAt: draft.lockedAt }

  const where =
    expectedRevision === undefined
      ? eq(autoSchedulePublications.contentId, contentId)
      : and(
          eq(autoSchedulePublications.contentId, contentId),
          eq(autoSchedulePublications.revision, expectedRevision),
        )

  const links = await listPublicationLinks(db, contentId)
  const snapshot: PublicationSnapshot = {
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
        affiliatePlatform: 'shopee',
        affiliateAccountId: l.affiliateAccountId,
        affiliateUrl: l.affiliateUrl,
      })),
    mediaKeys: [],
    revision: draft.revision,
  }
  const lockedAt = new Date().toISOString()

  const updated = await db
    .update(autoSchedulePublications)
    .set({ lockedAt, snapshot, updatedAt: lockedAt })
    .where(where)
    .returning()

  if (updated.length === 0) {
    if (expectedRevision !== undefined) {
      throw new Error('Materi publikasi sudah berubah — muat ulang lalu catat ulang')
    }
    return null
  }
  return { caption: draft.caption, lockedAt }
}

/** Convenience for the reconciliation path: the stage a row is waiting on. */
export async function pendingStageFor(
  db: DbConnection,
  queueId: string,
  platform: string,
): Promise<StageKind | null> {
  const stages = await db.select().from(autoScheduleStages).where(eq(autoScheduleStages.queueId, queueId))
  for (const kind of stagesForPlatform(platform)) {
    const stage = stages.find((s) => s.kind === kind)
    if (!stage || stage.status !== 'completed') return kind
  }
  return null
}

/** Read-only helper used by tests and the API to describe a row's account. */
export async function describeRowAccount(db: DbConnection, accountId: string): Promise<string | null> {
  const [account] = await db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1)
  return account?.username ?? null
}

/** Ensures a stray Unggahan is never left pointing at a deleted queue row. */
export async function unggahanExists(db: DbConnection, id: string | null): Promise<boolean> {
  if (!id) return false
  const [row] = await db.select({ id: unggahans.id }).from(unggahans).where(eq(unggahans.id, id)).limit(1)
  return Boolean(row)
}
