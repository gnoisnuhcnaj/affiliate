import { eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  unggahans,
  type CommentBlock,
} from '@/db/schema'
import { createUnggahan, updateUnggahan, validateUnggahan } from './api-unggahan'
import { getQueueRow } from './api-auto-schedule'
import { syncRowStatus } from './publication-dispatch'
import { composeCommentBlocks, listPublicationLinks } from './publication-draft'
import { ensureStages, stagesForPlatform, type StageKind } from './publication-stages'
import { parseManualTime } from './wib-time'
import { detectPlatformByMarker, requireSafeLink } from './link-validation'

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

  const invalidUrl = requireSafeLink(input.url)
  if (invalidUrl) throw new Error(invalidUrl)

  // The link must belong to the platform this row is about, else a TikTok URL
  // could be recorded as a Threads publication. Applied to BOTH stages: the
  // main post and its self-comment go out through the same identity, so a
  // comment link from another platform is the same lie. Unrecognized hosts
  // (shorteners like shp.ee/bit.ly) pass so staff's link still lands — the
  // gate rejects only what clearly belongs elsewhere.
  const detected = detectPlatformByMarker(input.url)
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

  // Read the CURRENT copy for this record. Nothing is frozen any more
  // (2026-09-24): the draft is always editable, so whatever is saved when a
  // stage is recorded is what that publication carries. Platforms recorded at
  // different times can therefore carry different wording, which was exactly
  // what freezing existed to prevent — accepted deliberately.
  const draft = await readDraft(db, row.contentId)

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
    const caption = draft?.caption ?? row.caption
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
      // WHO recorded this stage, as distinct from who posted the main one.
      // Without it the comment stage has no person at all, and /uploaded's
      // `PIC Komentar` column would be permanently blank — the column existed
      // in the schema from the start but nothing ever wrote it (2026-10-01).
      ...(input.picMemberId ? { recordedByMemberId: input.picMemberId } : {}),
      ...(row.platform === 'shopee' && input.kind === 'main' ? { cartConfirmed: true } : {}),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(autoScheduleStages.id, target.id))

  // Capture the comment that just went out. The shared draft stays editable
  // after this point (2026-09-24), so this column is the only place the text
  // that was actually posted is kept — reading it from the draft later would
  // report what the copy says NOW, which may be nothing like it.
  //
  // Keyed on `row.unggahanId` (the row's own main-post record) rather than the
  // local `unggananId`, which is null here: creating an Unggahan is a main-stage
  // concern, and the comment stage never creates one of its own.
  if (input.kind === 'comment' && row.unggahanId && draft) {
    await updateUnggahan(db, row.unggahanId, {
      commentText: await composePostedComment(db, row.contentId, draft),
    })
  }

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
    lockedAt: null,
  }
}

/**
 * The draft as it stands right now, or null when none was ever created.
 *
 * The comment parts come back too, not the caption alone: recording the comment
 * stage is the one moment the text can still be captured as it is SENT (see
 * `recordManualStage`), and a narrower read would mean the composition had to be
 * re-queried there.
 */
async function readDraft(
  db: DbConnection,
  contentId: string,
): Promise<{ caption: string; commentText: string; commentBlocks: CommentBlock[] } | null> {
  const [draft] = await db
    .select()
    .from(autoSchedulePublications)
    .where(eq(autoSchedulePublications.contentId, contentId))
    .limit(1)
  return draft
    ? {
        caption: draft.caption,
        commentText: draft.commentText,
        commentBlocks: draft.commentBlocks,
      }
    : null
}

/**
 * The comment as it reads on the platform: the operator's free text with the
 * affiliate links resolved in place.
 *
 * Reuses `composeCommentBlocks` rather than assembling the string here, so the
 * capture follows exactly the one composition path the editor previewed — a
 * second assembly is the kind of drift that makes a stored record disagree
 * with the copy.
 *
 * The links are resolved LIVE, which is the app-wide rule (CLAUDE.md, Effective
 * affiliate link) and the same one `caption` already follows. The one thing
 * this cannot claim: staff paste the comment BEFORE recording it, so a link
 * re-registered in between would be captured as the new one. That is the same
 * limit the caption column has always had, not a new one.
 */
async function composePostedComment(
  db: DbConnection,
  contentId: string,
  draft: { commentText: string; commentBlocks: CommentBlock[] },
): Promise<string> {
  const links = await listPublicationLinks(db, contentId)
  return composeCommentBlocks(
    draft.commentBlocks,
    links.filter((l) => !l.missing),
    draft.commentText,
  )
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
