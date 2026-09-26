import { asc, eq, inArray } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts, contentProducts, contents, products, unggahans } from '@/db/schema'
import { detectPlatform } from './api-unggahan'
import { businessDateToday } from './day-window'
import { parseManualTime } from './wib-time'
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
      // The Content's CHOSEN handle, which is what targets are matched
      // against (2026-09-26) — not the TikTok account's, which routinely
      // carries a different spelling of the same name.
      identityUsername: item.accountUsername,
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
 * Does this Content still owe a TikTok publication?
 *
 * The one rule behind the Workspace's backlog mark. It used to live inside a
 * `findBacklogContents` query that listed the whole backlog on the old
 * /auto-schedule page; the page is gone, so the rule is all that is left — and
 * it stays a pure function so it can be tested without a database.
 *
 * Two conditions, both necessary:
 * - **has a product.** A Content with no product cannot be marketed either way,
 *   so flagging it would be noise that never clears.
 * - **no TikTok Unggahan.** Auto Schedule copies FROM that publication, so
 *   without it the Content is invisible to the queue.
 */
export function needsTiktokBackfill(input: {
  /** Every platform this Content already has an Unggahan on. */
  platforms: readonly string[]
  hasProduct: boolean
}): boolean {
  if (!input.hasProduct) return false
  return !input.platforms.some((platform) => platform === SOURCE_PLATFORM)
}

/**
 * Read the publication date off a request body into the instant we store.
 *
 * Both `YYYY-MM-DD` and `YYYY-MM-DDTHH:mm` are accepted, and the result is a
 * UTC ISO instant — the same shape `recordManualStage` and `parseManualTime`
 * already write, so every row in the panel reads its clock the same way.
 *
 * The conversion is NOT optional. `new Date('2026-09-05T14:30')` carries no
 * zone, so it is read as UTC and rendered back through `formatWib` as
 * **21.30** — seven hours late, on a UTC server (what the Dockerfile runs).
 * Storing the operator's string verbatim was the obvious choice and the wrong
 * one; measured, not assumed (2026-09-25).
 *
 * The bare-day form is kept as a stored instant too, not as the raw string:
 * `recordManualStage` does the same, and mixing the two shapes in one column
 * is what made this bug invisible in the first place.
 *
 * This had been a third copy of the date rule (the others being
 * `validateQuickReportSections` and `parseManualTime`), inline in the backfill
 * route — where anchoring on the day alone made it reject every value that
 * carried an hour, silently replacing the operator's time with today's date.
 * Delegating is what keeps that from happening a fourth time.
 */
export function parsePublicationDate(raw: string | null | undefined, fallback: string): string {
  const value = (raw ?? '').trim()
  const parsed = parseManualTime(value)
  if (parsed) return parsed.iso
  const fallbackDay = parseManualTime(fallback)
  return fallbackDay ? fallbackDay.iso : fallback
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
