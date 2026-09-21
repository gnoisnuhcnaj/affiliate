import { asc, eq, inArray } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts, contentProducts, contentSlides, contents, products, unggahans } from '@/db/schema'
import { detectPlatform } from './api-unggahan'
import { businessDateToday } from './day-window'
import { memberNameMap, picDisplayName } from './pic'
import { getCaptionTemplate } from './settings'
import type { QueueCandidate, QueueAccount } from './auto-schedule'
/**
 * Turning stored data into queue candidates (ADR-0021).
 *
 * The rules in `lib/auto-schedule.ts` are pure and know nothing about the
 * database; this module is the only place that reads rows and hands them over.
 * Keeping the two apart is what lets the rules stay testable without a
 * database — and what stops SQL from leaking into them.
 */

/** The platform a Content must already have been published on to be copied. */
const SOURCE_PLATFORM = 'tiktok'

/**
 * Build the candidate for one Content.
 *
 * Returns nothing when the Content has not been out on TikTok: there is nothing
 * to copy yet. That is also why "uploaded but not reported" cannot be detected
 * from inside the system — both states look identical here, which is exactly
 * why tiket 05 makes the TikTok link part of creating a Content.
 */
export async function buildCandidatesForContent(
  db: DbConnection,
  contentId: string,
): Promise<QueueCandidate[]> {
  const [item] = await db.select().from(contents).where(eq(contents.id, contentId)).limit(1)
  if (!item) return []

  const published = await db.select().from(unggahans).where(eq(unggahans.contentId, contentId))
  if (!published.some((u) => u.platform === SOURCE_PLATFORM)) return []

  const sourceUnggahan = published.find((u) => u.platform === SOURCE_PLATFORM)
  if (!sourceUnggahan) return []

  // Archived Akun are excluded entirely (CONTEXT.md, Arsip Akun): they are
  // hidden from the registry, so using one — as the source to copy from, or as
  // a target to copy to — would post through an identity the team retired.
  const registry = (await db.select().from(accounts)).filter((a) => a.archivedAt === null)
  const sourceAccount = registry.find((a) => a.id === sourceUnggahan.socialAccountId)
  // Without the source Akun there is no username to match targets against, so
  // there is no safe way to pick where to copy to.
  if (!sourceAccount) return []

  const featured = await db
    .select()
    .from(contentProducts)
    .where(eq(contentProducts.contentId, contentId))
    .orderBy(asc(contentProducts.position))

  const ids = featured.map((f) => f.productId).filter((id): id is string => Boolean(id))
  const liveProducts = ids.length > 0 ? await db.select().from(products).where(inArray(products.id, ids)) : []
  const byId = new Map(liveProducts.map((p) => [p.id, p]))

  // Registry wins over the snapshot (ADR-0001 / ADR-0008): a renamed or
  // re-linked product propagates to everything that markets it.
  const productNames = featured.map((f) => f.productId ? byId.get(f.productId)?.name ?? f.productName : f.productName)
  const primary = featured[0]
  const primaryLink = primary?.productId
    ? byId.get(primary.productId)?.shopeeLink ?? primary.shopeeLink
    : primary?.shopeeLink ?? ''

  return [
    {
      contentId: item.id,
      contentCode: item.contentCode,
      productNames,
      productIds: ids,
      primaryLink,
      captionTemplate: await getCaptionTemplate(db),
      sourceAccount: { id: sourceAccount.id, username: sourceAccount.username, platform: sourceAccount.platform },
      accounts: registry.map(toQueueAccount),
      existingPlatforms: [...new Set(published.map((u) => u.platform))],
      today: businessDateToday(),
    },
  ]
}

/** Candidates for every Content that is out on TikTok and still owes work. */
export async function buildAllCandidates(db: DbConnection): Promise<QueueCandidate[]> {
  const rows = await db.select({ id: contents.id }).from(contents)
  const candidates: QueueCandidate[] = []
  for (const row of rows) {
    candidates.push(...(await buildCandidatesForContent(db, row.id)))
  }
  return candidates
}

/**
 * One platform this Content is already out on.
 *
 * Carries the Akun and the date, not just the platform name, because the panel
 * renders a finished platform exactly as it renders a finished queue row: with
 * the identity that posted it and when. A bare platform list left those rows
 * blank while the TikTok row above them named its account, which read as if the
 * work had vanished rather than completed.
 */
export interface PublishedUpload {
  platform: string
  accountUsername: string | null
  accountArchived: boolean
  /** ISO date, day precision — an Unggahan records the day, not a time. */
  uploadedAt: string
  linkUpload: string
}

/**
 * The few columns grouping needs, for specific Content ids.
 *
 * Reads only what the card shows — identity, code, media keys, PIC, and the
 * Unggahan per platform — rather than whole Content rows, so the queue view
 * never drags the entire library down.
 *
 * PIC is resolved to a NAME here, not passed through as an id: the card has no
 * roster of its own to join against, and a name that goes stale when a member is
 * renamed would be worse than no name at all. `picDisplayName` joins it live.
 *
 * `publishedUploads` is what lets the panel tell the two reasons a platform can
 * have NO queue row apart: it is already out there (nothing to do), or no Akun
 * matches the source identity (an account still has to be registered).
 * `buildQueue` skips both for different reasons and the row alone cannot say
 * which — see the note on `QueueContentGroup.publishedUploads`.
 */
export async function listContentsByIds(
  db: DbConnection,
  ids: string[],
): Promise<
  Array<{
    id: string
    contentCode: string | null
    filename: string
    videoFilename: string | null
    slideFilenames: string[]
    picName: string | null
    publishedUploads: PublishedUpload[]
  }>
> {
  if (ids.length === 0) return []
  const [rows, slides, memberNames, published] = await Promise.all([
    db
      .select({
        id: contents.id,
        contentCode: contents.contentCode,
        filename: contents.filename,
        videoFilename: contents.videoFilename,
        picMemberId: contents.picMemberId,
        picName: contents.picName,
      })
      .from(contents)
      .where(inArray(contents.id, ids)),
    // One query for every slide of every Content, rather than one per Content:
    // this runs on every queue read.
    ids.length > 0
      ? db
          .select()
          .from(contentSlides)
          .where(inArray(contentSlides.contentId, ids))
          .orderBy(asc(contentSlides.position))
      : Promise.resolve([]),
    memberNameMap(db),
    // Same reasoning as the slides: one query for every Unggahan of every
    // Content, not one per Content. Joined to the Akun so a finished platform
    // can name the identity that posted it — an archived one included, since
    // the row must still say WHO, not just THAT.
    db
      .select({
        contentId: unggahans.contentId,
        platform: unggahans.platform,
        uploadedAt: unggahans.uploadedAt,
        linkUpload: unggahans.linkUpload,
        accountUsername: accounts.username,
        accountArchivedAt: accounts.archivedAt,
      })
      .from(unggahans)
      .leftJoin(accounts, eq(accounts.id, unggahans.socialAccountId))
      .where(inArray(unggahans.contentId, ids)),
  ])

  const byContent = new Map<string, string[]>()
  for (const slide of slides) {
    const list = byContent.get(slide.contentId) ?? []
    list.push(slide.filename)
    byContent.set(slide.contentId, list)
  }

  const uploadsByContent = new Map<string, PublishedUpload[]>()
  for (const u of published) {
    const list = uploadsByContent.get(u.contentId) ?? []
    list.push({
      platform: u.platform,
      accountUsername: u.accountUsername ?? null,
      accountArchived: u.accountArchivedAt !== null,
      uploadedAt: u.uploadedAt,
      linkUpload: u.linkUpload,
    })
    uploadsByContent.set(u.contentId, list)
  }

  return rows.map((r) => ({
    id: r.id,
    contentCode: r.contentCode,
    filename: r.filename,
    videoFilename: r.videoFilename,
    slideFilenames: byContent.get(r.id) ?? [],
    publishedUploads: uploadsByContent.get(r.id) ?? [],
    // Null rather than '' when nobody is recorded: the card renders an em dash
    // for that, and an empty string would be indistinguishable from a member
    // whose name is genuinely blank.
    picName: picDisplayName(r.picMemberId, r.picName, memberNames),
  }))
}

export interface BacklogEntry {
  contentId: string
  /** ID Content — what the page shows so staff know which item to fix. */
  contentCode: string | null
}

/**
 * Content with products but no TikTok Unggahan — the one-time backfill.
 *
 * These cannot be told apart from Content that was simply never uploaded, which
 * is why the list is a prompt to act rather than an accusation: staff fill in
 * the link, and the entry disappears.
 *
 * Content without products is skipped: it cannot be marketed either way, so
 * flagging it would be noise that never clears.
 */
export async function findBacklogContents(db: DbConnection): Promise<BacklogEntry[]> {
  const rows = await db.select().from(contents)
  const entries: BacklogEntry[] = []

  for (const item of rows) {
    const published = await db.select({ platform: unggahans.platform }).from(unggahans).where(eq(unggahans.contentId, item.id))
    if (published.some((u) => u.platform === SOURCE_PLATFORM)) continue

    const [featured] = await db
      .select({ id: contentProducts.id })
      .from(contentProducts)
      .where(eq(contentProducts.contentId, item.id))
      .limit(1)
    if (!featured) continue

    entries.push({ contentId: item.id, contentCode: item.contentCode })
  }
  return entries
}

/**
 * Validate the TikTok publication a Content claims to come from.
 *
 * Returns an Indonesian message, or null when the pair is usable — the same
 * contract as `validateUnggahan` and `validateQuickReportSections`, so the
 * route and the form agree on one set of rules.
 *
 * Live here rather than in the route so both ends can share it: a rule that
 * only existed server-side would let the client accept input the server then
 * rejects.
 */
export function validateTiktokPublication(input: {
  accountId: string | null | undefined
  link: string | null | undefined
}): string | null {
  if (!input.accountId?.trim()) return 'Akun TikTok wajib dipilih'
  const link = input.link?.trim() ?? ''
  if (!link) return 'Link TikTok wajib diisi'
  // Subdomain-aware, so the short links staff copy from the app pass.
  if (detectPlatform(link) !== 'tiktok') return 'Link harus berasal dari TikTok'
  return null
}

function toQueueAccount(row: typeof accounts.$inferSelect): QueueAccount {
  return { id: row.id, username: row.username, platform: row.platform }
}
