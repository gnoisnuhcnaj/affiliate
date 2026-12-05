import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { DEFAULT_PROVIDER_ID } from './automate-tools/registry'
// Type-only: this module already imports plenty from './auto-schedule', and a
// value import here would risk a cycle for no benefit.
import type { ConnectionStatus } from './account-connection'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  contentProducts,
  products,
  unggahanCartProducts,
  unggahanProducts,
  unggahans,
} from '@/db/schema'
import {
  buildQueue,
  findOrphanQueueRows,
  isApiServable,
  pickQueueTargetFor,
  QUEUE_STATUSES,
  reconcileQueueRows,
  type AutoSchedulePlatform,
  type QueueCandidate,
  type QueueRow,
  type QueueStatus,
} from './auto-schedule'
import { createUnggahan, updateUnggahan, validateUnggahan, type UnggahanInput } from './api-unggahan'
import { ensureStages } from './publication-stages'
import { parseManualTime } from './wib-time'
import { businessDateToday } from './day-window'
import { buildAllCandidates, buildCandidatesForContent, validateTiktokPublication } from './queue-build'
import type { SourceUpload } from '@/components/auto-schedule-types'
import { composeCommentBlocks, listPublicationLinks } from './publication-draft'

/**
 * Persistence for the Antrean Auto Schedule (ADR-0021).
 *
 * These functions are the only writers of the queue table. They are
 * deliberately narrow — one function per transition — so the lifecycle has
 * exactly one place to read, and no caller can put a row into a state the
 * rules in `lib/auto-schedule.ts` would not produce.
 */

/**
 * Statuses that still represent work, and so block deleting the Content.
 *
 * 'completed' is excluded: a finished row is history, and counting it would
 * make old Content undeletable forever.
 */
const ACTIVE_STATUSES: QueueStatus[] = QUEUE_STATUSES.filter((s) => s !== 'completed')

export interface QueueRowRecord {
  id: string
  contentId: string
  platform: string
  accountId: string
  caption: string
  /** JSON-encoded product id list — order matters, position 1 is primary. */
  productIds: string[]
  scheduledFor: string
  status: QueueStatus
  externalPostId: string | null
  publishedUrl: string | null
  failureReason: string | null
  unggahanId: string | null
}

/**
 * Store the derived rows, skipping any the Content already has.
 *
 * Re-running the queue build is safe: a row that exists for the same Content ×
 * platform × Akun is left alone rather than reset — otherwise rebuilding would
 * silently discard a caption the user edited or a status they advanced.
 */
export async function upsertQueueRows(db: DbConnection, rows: QueueRow[]): Promise<void> {
  if (rows.length === 0) return
  const existing = await db
    .select({ contentId: autoScheduleQueue.contentId, platform: autoScheduleQueue.platform, accountId: autoScheduleQueue.accountId })
    .from(autoScheduleQueue)

  const seen = new Set(existing.map((r) => `${r.contentId}|${r.platform}|${r.accountId}`))
  const fresh = rows.filter((r) => !seen.has(`${r.contentId}|${r.platform}|${r.accountId}`))
  if (fresh.length === 0) return

  await db.insert(autoScheduleQueue).values(
    fresh.map((r) => ({
      id: nanoid(),
      contentId: r.contentId,
      platform: r.platform,
      accountId: r.accountId,
      caption: r.caption,
      productIds: JSON.stringify(r.productIds),
      scheduledFor: r.scheduledFor,
      status: r.status,
      externalPostId: null,
      publishedUrl: null,
      failureReason: null,
    })),
  )
}

/**
 * Apply `reconcileQueueRows` to the stored queue: fix rows built under an
 * older identity, and drop the ones no Akun can serve.
 *
 * Only rows with NOTHING recorded qualify — see `reconcileQueueRows` for why
 * history must not be re-pointed. Everything else is left where it is, exactly
 * as `upsertQueueRows` leaves it.
 */
export async function reconcileStoredQueueRows(
  db: DbConnection,
  candidates: QueueCandidate[],
): Promise<{ repointed: number; deleted: number }> {
  const untouched = await db
    .select({
      id: autoScheduleQueue.id,
      contentId: autoScheduleQueue.contentId,
      platform: autoScheduleQueue.platform,
      accountId: autoScheduleQueue.accountId,
    })
    .from(autoScheduleQueue)
    .where(
      and(
        eq(autoScheduleQueue.status, 'pending'),
        isNull(autoScheduleQueue.externalPostId),
        isNull(autoScheduleQueue.publishedUrl),
        isNull(autoScheduleQueue.failureReason),
        isNull(autoScheduleQueue.unggahanId),
      ),
    )

  const actions = reconcileQueueRows(untouched, candidates)
  let repointed = 0
  let deleted = 0
  for (const action of actions) {
    if (action.kind === 'repoint') {
      await db
        .update(autoScheduleQueue)
        .set({ accountId: action.accountId, updatedAt: new Date().toISOString() })
        .where(eq(autoScheduleQueue.id, action.id))
      repointed++
    } else {
      await db.delete(autoScheduleQueue).where(eq(autoScheduleQueue.id, action.id))
      deleted++
    }
  }
  return { repointed, deleted }
}

export async function listQueueRows(db: DbConnection): Promise<QueueRowRecord[]> {
  const rows = await db.select().from(autoScheduleQueue)
  return rows.map(toRecord)
}

/**
 * Queue rows widened with what the auto button needs to decide.
 *
 * The availability gate reads the mapped integration AND its last checked
 * connection: an integration id alone says someone once linked it, not that the
 * account can still post. Joining here keeps that decision out of the UI, where
 * a stale id would otherwise render a green button that fails on click.
 */
export async function listQueueRowsWithConnection(db: DbConnection): Promise<
  Array<
    QueueRowRecord & {
      integrationId: string | null
      providerId: string
      connectionStatus: string | null
      accountPlatform: string | null
      accountArchived: boolean
      /**
       * The Akun's username, joined here because the panel shows it.
       *
       * Read from the row's OWN `accountId`, so it is the account this platform
       * will actually post through — not the source account it was matched
       * from. Those are the same identity today (`sameIdentity` in
       * lib/auto-schedule.ts matches on username), but the stored id is what
       * history must follow, and a rename would separate them.
       */
      accountUsername: string | null
      bufferConnectionId: string | null
    }
  >
> {
  const rows = await db
    .select({
      row: autoScheduleQueue,
      integrationId: accounts.postnifyIntegrationId,
      providerId: accounts.automateTool,
      bufferConnectionId: accounts.bufferConnectionId,
      connectionStatus: accounts.postnifyStatus,
      accountPlatform: accounts.platform,
      archivedAt: accounts.archivedAt,
      accountUsername: accounts.username,
    })
    .from(autoScheduleQueue)
    .leftJoin(accounts, eq(accounts.id, autoScheduleQueue.accountId))

  return rows.map((entry) => ({
    ...toRecord(entry.row),
    integrationId: entry.integrationId ?? null,
    providerId: entry.providerId ?? 'postnify',
    bufferConnectionId: entry.bufferConnectionId,
    connectionStatus: entry.connectionStatus ?? null,
    accountPlatform: entry.accountPlatform ?? null,
    accountArchived: entry.archivedAt !== null,
    accountUsername: entry.accountUsername ?? null,
  }))
}

export async function getQueueRow(db: DbConnection, id: string): Promise<QueueRowRecord | null> {
  const [row] = await db.select().from(autoScheduleQueue).where(eq(autoScheduleQueue.id, id)).limit(1)
  return row ? toRecord(row) : null
}

/** Approve sent the post to the engine; remember the engine's handle for it. */
export async function recordSubmission(db: DbConnection, id: string, externalPostId: string): Promise<void> {
  await db
    .update(autoScheduleQueue)
    .set({ status: 'progress', externalPostId, failureReason: null, updatedAt: new Date().toISOString() })
    .where(eq(autoScheduleQueue.id, id))
}

/**
 * The post is out.
 *
 * `unggahanId` is stored alongside the URL so the hand-off is recorded: it is
 * what stops a retry from creating a second Unggahan for one publication.
 */
export async function recordCompletion(
  db: DbConnection,
  id: string,
  result: { publishedUrl: string; unggahanId: string | null },
): Promise<void> {
  await db
    .update(autoScheduleQueue)
    .set({
      status: 'completed',
      publishedUrl: result.publishedUrl,
      unggahanId: result.unggahanId,
      failureReason: null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(autoScheduleQueue.id, id))
}

/** Keep the row visible with its reason — failures must not disappear. */
export async function recordFailure(db: DbConnection, id: string, reason: string): Promise<void> {
  await db
    .update(autoScheduleQueue)
    .set({ status: 'failed', failureReason: reason, updatedAt: new Date().toISOString() })
    .where(eq(autoScheduleQueue.id, id))
}

/**
 * Remove the queue rows that have no live Akun left to post through.
 *
 * The write half of `findOrphanQueueRows`: the rules decide, this deletes.
 * Returns the rows it removed so a caller can report what changed rather than
 * claiming a clean-up it did not do.
 *
 * Stages cascade with their row (`autoScheduleStages.queueId` is
 * `onDelete: 'cascade'`), so a deleted row leaves nothing behind to point at a
 * queue that no longer exists.
 *
 * Deliberately NOT folded into `upsertQueueRows`: that function's whole
 * guarantee is that it only ever ADDS, which is what makes it safe to call on
 * every Unggahan write. A delete hiding inside it would turn "record this
 * publication" into "and remove things", which no caller asked for.
 */
export async function pruneOrphanQueueRows(db: DbConnection): Promise<number> {
  const [rows, registry] = await Promise.all([
    db
      .select({
        id: autoScheduleQueue.id,
        accountId: autoScheduleQueue.accountId,
        platform: autoScheduleQueue.platform,
        status: autoScheduleQueue.status,
      })
      .from(autoScheduleQueue),
    // The FULL registry, archived rows included: `findOrphanQueueRows` needs to
    // tell "archived" from "never existed", and a filtered read cannot.
    db.select({ id: accounts.id, archived: accounts.archivedAt }).from(accounts),
  ])

  const orphans = findOrphanQueueRows(
    rows.map((row) => ({
      id: row.id,
      accountId: row.accountId,
      platform: row.platform,
      status: row.status as QueueStatus,
    })),
    registry.map((account) => ({ id: account.id, archived: account.archived !== null })),
  )
  if (orphans.length === 0) return 0

  await db.delete(autoScheduleQueue).where(
    inArray(
      autoScheduleQueue.id,
      orphans.map((row) => row.id),
    ),
  )
  return orphans.length
}

export async function deleteQueueRow(db: DbConnection, id: string): Promise<void> {
  await db.delete(autoScheduleQueue).where(eq(autoScheduleQueue.id, id))
}

/**
 * Remove a Content's finished rows so the RESTRICT foreign key does not block
 * its deletion.
 *
 * Callers must have already established that nothing is ACTIVE — this deletes
 * unconditionally, because it exists precisely to clear history, not work.
 */
export async function deleteQueueRowsForContent(db: DbConnection, contentId: string): Promise<void> {
  await db.delete(autoScheduleQueue).where(eq(autoScheduleQueue.contentId, contentId))
}

/**
 * How much unfinished work a Content still has.
 *
 * Used to refuse deletion while a queue is live. Two exclusions, and both
 * matter:
 *
 * - 'completed' rows are history, and counting them would make old Content
 *   undeletable forever.
 * - rows for platforms NO ENGINE can post (Shopee today — ADR-0022) can never
 *   leave the queue on their own. Counting them would be a lock with no way
 *   out: nobody could finish the row and nobody could delete the Content.
 */
export async function countActiveRowsForContent(db: DbConnection, contentId: string): Promise<number> {
  const rows = await db
    .select({ id: autoScheduleQueue.id, platform: autoScheduleQueue.platform })
    .from(autoScheduleQueue)
    .where(and(eq(autoScheduleQueue.contentId, contentId), inArray(autoScheduleQueue.status, ACTIVE_STATUSES)))
  return rows.filter((row) => isApiServable(row.platform)).length
}

/**
 * The TikTok Unggahan of each Content — its SOURCE publication.
 *
 * Auto Schedule copies FROM TikTok, so that publication has no queue row of its
 * own, and the right pane would otherwise have no way to show TikTok at all. It
 * is read (never written) here so the panel can render TikTok's single step with
 * the date the Content actually went out there.
 *
 * Carries the AKUN too, joined live: TikTok is the source every other platform
 * is matched against, so "which identity is this Content coming from?" is the
 * question the whole row exists to answer. Without it the row showed a date and
 * nothing else, while every target row beneath it named its account.
 *
 * The username is read through the row's own `socialAccountId`, the same field
 * `buildCandidatesForContent` uses to pick the source — so the name shown and
 * the identity matched against are guaranteed to be the same account.
 *
 * `accountArchived` is read WITHOUT filtering the join: an archived Akun is
 * retired, not gone, and the row must still name it — that is the whole point
 * of showing "Archived" beside a name instead of an anonymous "No Account".
 *
 * One query for every Content, rather than one per Content: this runs on every
 * queue read. Contents without a TikTok Unggahan simply do not appear in the
 * map — the panel decides what a missing source means.
 */
export async function listSourceUploads(
  db: DbConnection,
  contentIds: string[],
): Promise<Map<string, SourceUpload>> {
  if (contentIds.length === 0) return new Map()
  // The cart ticks and the marketed product list both hang off the Unggahan,
  // which is only known once the row below is in hand — so they are fetched as
  // their own two queries rather than joined. A per-row subselect would have
  // been one round trip, but this list already runs three times per Workspace
  // render, and the payload feeds a badge that has to be right rather than
  // fast (2026-09-29).
  const [rows, cartRows, productRows] = await Promise.all([
    db
      .select({
        id: unggahans.id,
        contentId: unggahans.contentId,
        linkUpload: unggahans.linkUpload,
        uploadedAt: unggahans.uploadedAt,
        cartConfirmed: unggahans.cartConfirmed,
        accountUsername: accounts.username,
        accountArchivedAt: accounts.archivedAt,
      })
      .from(unggahans)
      .leftJoin(accounts, eq(accounts.id, unggahans.socialAccountId))
      .where(and(inArray(unggahans.contentId, contentIds), eq(unggahans.platform, 'tiktok'))),
    db
      .select({ unggahanId: unggahanCartProducts.unggahanId, productId: unggahanCartProducts.productId })
      .from(unggahanCartProducts),
    // NAMES as well as ids: the cart is edited from the panel (2026-09-30),
    // and a checkbox row needs a label. `position` keeps the same order the
    // /uploaded table shows, so the two surfaces list them identically.
    db
      .select({
        unggahanId: unggahanProducts.unggahanId,
        productId: unggahanProducts.productId,
        name: products.name,
      })
      .from(unggahanProducts)
      .innerJoin(products, eq(products.id, unggahanProducts.productId))
      .orderBy(asc(unggahanProducts.position)),
  ])

  const cartByUnggahan = new Map<string, string[]>()
  for (const r of cartRows) {
    const list = cartByUnggahan.get(r.unggahanId) ?? []
    list.push(r.productId)
    cartByUnggahan.set(r.unggahanId, list)
  }
  const productIdsByUnggahan = new Map<string, Array<{ id: string; name: string }>>()
  for (const r of productRows) {
    const list = productIdsByUnggahan.get(r.unggahanId) ?? []
    list.push({ id: r.productId, name: r.name })
    productIdsByUnggahan.set(r.unggahanId, list)
  }

  const byContent = new Map<string, SourceUpload>()
  for (const row of rows) {
    // First wins: a duplicate TikTok Unggahan is already refused on write
    // (see `backfillTiktokPublication`), so this only guards legacy rows.
    if (byContent.has(row.contentId)) continue
    const names = productIdsByUnggahan.get(row.id) ?? []
    const ticked = cartByUnggahan.get(row.id) ?? []
    const tickedSet = new Set(ticked)
    byContent.set(row.contentId, {
      id: row.id,
      linkUpload: row.linkUpload,
      uploadedAt: row.uploadedAt,
      accountUsername: row.accountUsername ?? null,
      accountArchived: row.accountArchivedAt !== null,
      cartConfirmed: row.cartConfirmed,
      cartProductIds: ticked,
      productCount: names.length,
      // `inCart` rides along so the dialog opens showing what is already
      // ticked, rather than blank and inviting a double-tick.
      products: names.map((p) => ({ ...p, inCart: tickedSet.has(p.id) })),
    })
  }
  return byContent
}

/**
 * Fill in the TikTok publication an old Content is missing.
 *
 * This is how the backlog gets cleared. Old Content was created before the
 * TikTok link was part of the form, so it has no TikTok Unggahan — which makes
 * it invisible to Auto Schedule, because copying starts FROM that publication.
 *
 * Refuses when the Content already went out on TikTok: a second TikTok
 * Unggahan would inflate /uploaded and leave the source of every copy
 * ambiguous. It is a correction of a missing record, not a way to record
 * another upload.
 *
 * The check is the shared one Content × platform = one Unggahan (2026-09-30)
 * rather than a TikTok-only rule, so this path and `POST /api/unggahan`
 * cannot drift apart on what counts as a duplicate.
 */
export async function backfillTiktokPublication(
  db: DbConnection,
  contentId: string,
  input: { accountId: string; link: string; uploadedAt: string; cartConfirmed?: boolean; cartProductIds?: string[] },
): Promise<string> {
  const link = input.link.trim()

  // Same shared rule the creation form uses, so a backlog entry cannot be
  // closed with a Shopee or Threads URL.
  const invalid = validateTiktokPublication({ accountId: input.accountId, link })
  if (invalid) throw new Error(invalid)

  const published = await db
    .select({ platform: unggahans.platform })
    .from(unggahans)
    .where(eq(unggahans.contentId, contentId))
  if (published.some((u) => u.platform === 'tiktok')) {
    throw new Error('Content ini sudah punya unggahan TikTok')
  }

  const featured = await db
    .select({ productId: contentProducts.productId })
    .from(contentProducts)
    .where(eq(contentProducts.contentId, contentId))
    .orderBy(asc(contentProducts.position))
  const productIds = featured
    .map((f) => f.productId)
    .filter((id): id is string => Boolean(id))

  // The Materi Publikasi Bersama, when this Content has one. It is what the
  // operator wrote above the panel, and it is what the post actually carried —
  // recording the publication without it would leave /uploaded showing an empty
  // Caption beside a draft that plainly has one (reported 2026-10-01).
  const [draft] = await db
    .select({
      caption: autoSchedulePublications.caption,
      commentText: autoSchedulePublications.commentText,
      commentBlocks: autoSchedulePublications.commentBlocks,
    })
    .from(autoSchedulePublications)
    .where(eq(autoSchedulePublications.contentId, contentId))
    .limit(1)

  // The comment as it reads ON TIKTOK, not the draft's raw text: the affiliate
  // links are resolved into it by `composeCommentBlocks`, exactly as
  // `composePostedComment` does for the other recording path. Storing the raw
  // `commentText` instead would put `[Tas Selempang Kanvas]`-style placeholders
  // in /uploaded where the reader expects the link the operator actually pasted.
  // A Content with no links yet contributes nothing — same rule, so a link
  // registered later cannot change a comment that already went out.
  const postedComment = draft
    ? composeCommentBlocks(
        draft.commentBlocks,
        (await listPublicationLinks(db, contentId)).filter((l) => !l.missing),
        draft.commentText,
      )
    : ''

  if (productIds.length === 0) {
    throw new Error('Content belum punya produk yang bisa dipasarkan')
  }

  return createUnggahan(db, {
    contentId,
    platform: 'tiktok',
    socialAccountId: input.accountId,
    linkUpload: link,
    uploadedAt: input.uploadedAt,
    // The shared draft's caption, the one the operator wrote above the panel
    // and the one that actually went out on the post. This path used to send
    // NO caption at all, so a TikTok publication recorded through this dialog
    // showed an empty Caption column in /uploaded while the draft behind it
    // plainly had text — reported 2026-10-01. `recordManualStage` has read the
    // draft the same way since it was written (`draft?.caption ?? row.caption`);
    // copying that rule is what stops the two paths from disagreeing about
    // what was posted.
    ...(draft?.caption ? { caption: draft.caption } : {}),
    // The comment too, for the same reason: the Komentar Sendiri is composed
    // from the draft's own blocks, so what TikTok shows is what the draft holds.
    ...(postedComment ? { commentText: postedComment } : {}),
    // Stored on the unggahan itself (column added 2026-09-23): TikTok has no
    // queue stage to hold the attestation, and the record IS the fact here.
    cartConfirmed: input.cartConfirmed,
    // Per-product ticks, when the dialog offered them. Optional on purpose —
    // the cart is filled days after the upload, so the dialog no longer
    // refuses to save an un-ticked product (request 2026-09-29). Guarded to
    // the Content's own featured products, which is the same set the dialog
    // offered and the only set a backfill can write.
    ...(input.cartProductIds !== undefined
      ? { cartProductIds: input.cartProductIds.filter((id) => productIds.includes(id)) }
      : {}),
    productIds,
  })
}

export interface ManualReportInput {
  link: string
  /** Business date (YYYY-MM-DD). Falls back to the row's own schedule date. */
  uploadedAt?: string
  caption?: string
  music?: string
  notes?: string
  picMemberId?: string | null
}

/**
 * Close a queue row by hand — staff uploaded it themselves, and now record it.
 *
 * Open to EVERY platform while the row is still waiting, not just to platforms
 * no engine can post (ADR-0023): an engine that keeps failing a Threads row
 * left it stuck with only a retry. The link is still validated against the
 * row's own platform, so opening it up opens no cross-platform hole.
 *
 * Re-submitting a row that is already completed CORRECTS it rather than adding
 * a second Unggahan — otherwise fixing a mistyped link would leave the wrong
 * publication in /uploaded and add a duplicate beside it.
 *
 * Products always come from the row: they were copied from the Content when the
 * row was built, and letting a form change them here would leave the Unggahan
 * disagreeing with the Content it belongs to.
 */
export async function recordManual(
  db: DbConnection,
  rowId: string,
  input: ManualReportInput,
): Promise<{ unggahanId: string }> {
  const link = input.link.trim()
  if (!link) throw new Error('Link unggahan wajib diisi')

  const row = await getQueueRow(db, rowId)
  if (!row) throw new Error('Baris tidak ditemukan')
  if (row.productIds.length === 0) {
    throw new Error('Baris tidak memuat produk untuk dipasarkan')
  }

  const invalid = validateUnggahan({
    platform: row.platform,
    linkUpload: link,
    productIds: row.productIds,
    contentId: row.contentId,
    socialAccountId: row.accountId,
  })
  if (invalid) throw new Error(invalid)

  const uploadedAt = input.uploadedAt?.trim() || row.scheduledFor || businessDateToday()
  const caption = input.caption?.trim() || row.caption

  const unggahanId =
    row.unggahanId ??
    (await createUnggahan(db, {
      contentId: row.contentId,
      platform: row.platform,
      socialAccountId: row.accountId,
      linkUpload: link,
      uploadedAt,
      caption,
      music: input.music?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      picMemberId: input.picMemberId ?? undefined,
      productIds: row.productIds,
    }))

  if (row.unggahanId) {
    // Only fields actually supplied — sending null for an untouched field would
    // wipe it, and `updateUnggahan` trims what it is given.
    // Only what was supplied. Sending the row's own caption back would look
    // harmless but silently undo a human edit, and nulling an unnamed PIC would
    // erase one — "leave it as it is" has to be expressible.
    const corrections: Partial<UnggahanInput> = {
      linkUpload: link,
      uploadedAt,
    }
    if (input.caption !== undefined) corrections.caption = input.caption
    if (input.music !== undefined) corrections.music = input.music
    if (input.notes !== undefined) corrections.notes = input.notes
    if (input.picMemberId) corrections.picMemberId = input.picMemberId
    await updateUnggahan(db, row.unggahanId, corrections)
  }

  await recordCompletion(db, rowId, { publishedUrl: link, unggahanId })
  return { unggahanId }
}

/**
 * Link an Akun to the engine's own account.
 *
 * Linking is not verifying: the status resets to 'unknown' because nothing has
 * been checked against the new mapping yet. Leaving a previous 'broken' there
 * would display a failure belonging to whatever was mapped before.
 */
export async function linkAccountToIntegration(
  db: DbConnection,
  accountId: string,
  integrationId: string,
  providerId: string = DEFAULT_PROVIDER_ID,
  identity?: { nativeAccountId: string; confirmed: boolean; connectionId?: string },
): Promise<void> {
  const trimmed = integrationId.trim()
  if (!trimmed) throw new Error('Integration id tidak boleh kosong')
  // The provider is written HERE, alongside the id, because an id without its
  // owner is what makes a second engine dispatch through the wrong client
  // (ADR-0035). Link and owner are one fact, so they are written together.
  const result = await db
    .update(accounts)
    .set({
      automateTool: providerId,
      bufferConnectionId: providerId === 'buffer' ? identity?.connectionId ?? null : null,
      automateToolNativeAccountId: identity?.nativeAccountId ?? null,
      automateToolIdentityConfirmed: identity?.confirmed ?? false,
      postnifyIntegrationId: trimmed,
      postnifyStatus: 'unknown',
      postnifyCheckedAt: null,
    })
    .where(eq(accounts.id, accountId))
  if (result.rowCount === 0) throw new Error('Akun tidak ditemukan')
}

/**
 * Detach an Akun from the engine. Status resets for the same reason.
 *
 * The provider is deliberately KEPT, not nulled: it records which machine this
 * Akun was last pointed at, and re-linking to a different one overwrites it. An
 * unlinked Akun has no engine, and `providerForAccount` already treats a null
 * provider as the default.
 */
export async function unlinkAccountIntegration(db: DbConnection, accountId: string): Promise<void> {
  await db
    .update(accounts)
    .set({ bufferConnectionId: null, postnifyIntegrationId: null, postnifyStatus: 'unknown', postnifyCheckedAt: null, automateToolNativeAccountId: null, automateToolIdentityConfirmed: false })
    .where(eq(accounts.id, accountId))
}

/** Integration mappings for every Akun that has one — the input to a sync. */
export async function listIntegrationMappings(db: DbConnection): Promise<
  Array<{
    accountId: string
    integrationId: string | null
    providerId: string
    platform: string
    username: string
    nativeAccountId: string | null
    identityConfirmed: boolean
    bufferConnectionId: string | null
  }>
> {
  const rows = await db
    .select({
      accountId: accounts.id,
      integrationId: accounts.postnifyIntegrationId,
      // Carried so a sync can resolve each row's own engine rather than
      // assuming every mapping belongs to the same machine (ADR-0035).
      providerId: accounts.automateTool,
      platform: accounts.platform,
      username: accounts.username,
      nativeAccountId: accounts.automateToolNativeAccountId,
      identityConfirmed: accounts.automateToolIdentityConfirmed,
      bufferConnectionId: accounts.bufferConnectionId,
    })
    .from(accounts)
    .where(isNull(accounts.archivedAt))
  return rows
}

/**
 * Record the outcome of one connection sync.
 *
 * Never writes `postnifyIntegrationId`: a failed check must not unlink an
 * account, or one engine outage would force re-linking every account by hand.
 *
 * `status` is typed as the closed union rather than `string`. The column is
 * free text with no constraint, so this parameter is the last place a typo can
 * be caught before it lands in the database — and a status the badge does not
 * recognise renders as "Not Connected", which reads as "no problem" for a row
 * that may well have one.
 */
export async function recordConnectionStatuses(
  db: DbConnection,
  results: Array<{ accountId: string; status: ConnectionStatus; checkedAt: string | null }>,
): Promise<void> {
  for (const result of results) {
    await db
      .update(accounts)
      .set({ postnifyStatus: result.status, postnifyCheckedAt: result.checkedAt })
      .where(eq(accounts.id, result.accountId))
  }
}

/**
 * Build this Content's queue rows and store them (ADR-0023).
 *
 * Called from every place an Unggahan is written, so the queue fills in on its
 * own instead of waiting for someone to press a button. Deliberately takes ONE
 * Content: a caller that just created an Unggahan knows exactly which Content
 * changed, and rebuilding everything would make every write O(all Content).
 *
 * Safe to call repeatedly — `upsertQueueRows` skips rows the Content already
 * has, so a caption someone edited or a status they advanced survives. That
 * guarantee is what makes calling this on every write safe at all.
 *
 * Reconciliation runs first, so a row built under an older identity is moved
 * (or dropped) before the insert could add a second row beside it.
 */
export async function buildQueueForContent(db: DbConnection, contentId: string): Promise<void> {
  const candidates = await buildCandidatesForContent(db, contentId)
  if (candidates.length === 0) return
  await reconcileStoredQueueRows(db, candidates)
  await upsertQueueRows(db, buildQueue(candidates))
}

/**
 * The queue row for one platform of one Content, created if it is not there.
 *
 * `buildQueue` deliberately SKIPS a platform the Content already has an
 * Unggahan for — there is nothing left to schedule. But that also means a
 * Content posted by hand never grows a row, and `recordManualStage` is keyed on
 * a row: so its later stages (a Comment on Threads or Facebook) had nowhere to
 * be recorded, and the panel's Post button did nothing at all rather than
 * opening a dialog (reported 2026-09-27).
 *
 * The row built here is honest about that: it is not claiming work nobody
 * scheduled, it is the record a hand-made stage needs in order to exist. Its
 * main stage is completed on creation when the Unggahan proves the post is
 * already out, so the panel reads it the way it read the Unggahan before.
 *
 * Returns null when no Akun matches the Content's handle for that platform —
 * there is nothing to build a row around, and the caller must say so rather
 * than invent an identity.
 */
export async function ensureQueueRowForPlatform(
  db: DbConnection,
  contentId: string,
  platform: AutoSchedulePlatform | 'tiktok',
): Promise<string | null> {
  const candidates = await buildCandidatesForContent(db, contentId)
  if (candidates.length === 0) return null
  await reconcileStoredQueueRows(db, candidates)

  const existing = (
    await db
      .select({ id: autoScheduleQueue.id })
      .from(autoScheduleQueue)
      .where(and(eq(autoScheduleQueue.contentId, contentId), eq(autoScheduleQueue.platform, platform)))
  )[0]
  if (existing) {
    const [publication] = await db.select().from(unggahans).where(and(
      eq(unggahans.contentId, contentId), eq(unggahans.platform, platform),
    )).limit(1)
    if (publication) {
      await db.transaction(async (tx) => {
        await ensureStages(tx as DbConnection, existing.id, platform)
        await hydrateRecordedMain(tx as DbConnection, existing.id, publication)
      })
    }
    return existing.id
  }

  const candidate = candidates[0]!
  const target = pickQueueTargetFor(candidate, platform)
  // No account for this platform under the Content's handle: say so instead of
  // building a row around an identity nobody chose.
  if (!target) return null

  const [publication] = await db.select().from(unggahans).where(and(
    eq(unggahans.contentId, contentId), eq(unggahans.platform, platform),
  )).limit(1)
  const id = nanoid()
  await db.transaction(async (tx) => {
    await tx.insert(autoScheduleQueue).values({
      id,
      contentId,
      platform,
      // A completed publication keeps the identity that actually posted it.
      accountId: publication?.socialAccountId ?? target.id,
      caption: candidate.captionTemplate,
      productIds: JSON.stringify(candidate.productIds),
      scheduledFor: candidate.today ?? businessDateToday(),
      status:
        publication && (platform === 'shopee' || platform === 'instagram' || platform === 'tiktok')
          ? 'completed'
          : 'pending',
      publishedUrl: publication?.linkUpload ?? null,
      unggahanId: publication?.id ?? null,
    })
    await ensureStages(tx as DbConnection, id, platform)
    if (publication) await hydrateRecordedMain(tx as DbConnection, id, publication)
  })
  return id
}

async function hydrateRecordedMain(db: DbConnection, queueId: string, publication: typeof unggahans.$inferSelect): Promise<void> {
  const time = parseManualTime(publication.uploadedAt)
  // Never overwrite a stage with an automatic attempt still in flight.
  await db.update(autoScheduleStages).set({
    status: 'completed',
    method: publication.method === 'auto' ? 'auto' : 'manual',
    resultUrl: publication.linkUpload,
    resultAt: time?.iso ?? null,
    timePrecision: time?.precision ?? 'unknown',
    cartConfirmed: publication.cartConfirmed,
  }).where(and(
    eq(autoScheduleStages.queueId, queueId), eq(autoScheduleStages.kind, 'main'),
    eq(autoScheduleStages.status, 'pending'), eq(autoScheduleStages.attemptNumber, 0),
  ))
  await db.update(autoScheduleQueue).set({
    unggahanId: publication.id,
    publishedUrl: publication.linkUpload,
    updatedAt: new Date().toISOString(),
  }).where(and(eq(autoScheduleQueue.id, queueId), isNull(autoScheduleQueue.unggahanId), isNull(autoScheduleQueue.externalPostId)))
}

/**
 * Rebuild the WHOLE queue: reconcile stale rows, insert what is missing, prune
 * orphans.
 *
 * The full-build counterpart to `buildQueueForContent`, for writes whose blast
 * radius is every Content — adding an Akun can qualify any of them, not just
 * one. The refresh endpoint and account creation both reach this, so "the
 * registry changed" always produces the same queue however it was reached.
 */
export async function rebuildQueue(
  db: DbConnection,
): Promise<{ rows: number; pruned: number; repointed: number; deleted: number }> {
  const candidates = await buildAllCandidates(db)
  const reconciled = await reconcileStoredQueueRows(db, candidates)
  const rows = buildQueue(candidates)
  await upsertQueueRows(db, rows)
  // After the inserts, so a row this build just created for a live Akun is
  // never a candidate for removal.
  const pruned = await pruneOrphanQueueRows(db)
  return { rows: rows.length, pruned, ...reconciled }
}

function toRecord(row: typeof autoScheduleQueue.$inferSelect): QueueRowRecord {
  let productIds: string[] = []
  try {
    const parsed: unknown = JSON.parse(row.productIds)
    if (Array.isArray(parsed)) productIds = parsed.filter((p): p is string => typeof p === 'string')
  } catch {
    // A malformed list must not make the whole queue unreadable — an empty
    // selection is the honest fallback, and the row can still be retried.
    productIds = []
  }
  return {
    id: row.id,
    contentId: row.contentId,
    platform: row.platform,
    accountId: row.accountId,
    caption: row.caption,
    productIds,
    scheduledFor: row.scheduledFor,
    status: row.status as QueueStatus,
    externalPostId: row.externalPostId,
    publishedUrl: row.publishedUrl,
    failureReason: row.failureReason,
    unggahanId: row.unggahanId,
  }
}
