import { asc, eq, inArray, isNull } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts, contentProducts, contents, productAffiliateLinks, products, unggahans } from '@/db/schema'
import { effectiveProductLinks } from './products'
import { detectPlatformByMarker } from './link-validation'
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

/** TikTok publication metadata is optional; the chosen handle drives all targets. */
const SOURCE_PLATFORM = 'tiktok'

export async function buildCandidatesForContent(db: DbConnection, contentId: string): Promise<QueueCandidate[]> {
  const rows = await db.select().from(contents).where(eq(contents.id, contentId)).limit(1)
  return loadCandidates(db, rows)
}

export async function buildAllCandidates(db: DbConnection): Promise<QueueCandidate[]> {
  return loadCandidates(db, await db.select().from(contents))
}

/** Read each relation once, for either a single Content or the whole rebuild. */
async function loadCandidates(db: DbConnection, rows: (typeof contents.$inferSelect)[]): Promise<QueueCandidate[]> {
  const eligible = rows.filter((row) => Boolean(row.accountUsername?.trim()))
  if (eligible.length === 0) return []
  const contentIds = eligible.map((row) => row.id)
  const [published, registry, featured, captionTemplate] = await Promise.all([
    db.select().from(unggahans).where(inArray(unggahans.contentId, contentIds)),
    db.select().from(accounts).where(isNull(accounts.archivedAt)),
    db.select().from(contentProducts).where(inArray(contentProducts.contentId, contentIds)).orderBy(asc(contentProducts.position)),
    getCaptionTemplate(db),
  ])
  const productIds = [...new Set(featured.map((row) => row.productId).filter((id): id is string => Boolean(id)))]
  const [liveProducts, affiliates] = productIds.length > 0 ? await Promise.all([
    db.select().from(products).where(inArray(products.id, productIds)),
    db.select().from(productAffiliateLinks).where(inArray(productAffiliateLinks.productId, productIds)),
  ]) : [[], []]
  const byProduct = new Map(liveProducts.map((row) => [row.id, row]))
  const productsByContent = new Map<string, typeof featured>()
  const uploadsByContent = new Map<string, typeof published>()
  for (const row of featured) {
    const group = productsByContent.get(row.contentId) ?? []
    group.push(row)
    productsByContent.set(row.contentId, group)
  }
  for (const row of published) {
    const group = uploadsByContent.get(row.contentId) ?? []
    group.push(row)
    uploadsByContent.set(row.contentId, group)
  }
  const affiliateByProduct = new Map<string, typeof affiliates>()
  for (const row of affiliates) {
    const group = affiliateByProduct.get(row.productId) ?? []
    group.push(row)
    affiliateByProduct.set(row.productId, group)
  }
  const registryById = new Map(registry.map((row) => [row.id, row]))
  const targetAccounts = registry.map(toQueueAccount)
  const today = businessDateToday()
  return eligible.map((item) => {
    const selected = productsByContent.get(item.id) ?? []
    const uploads = uploadsByContent.get(item.id) ?? []
    const source = uploads.find((row) => row.platform === SOURCE_PLATFORM)
    const sourceAccount = source ? registryById.get(source.socialAccountId) : undefined
    const primary = selected[0]
    const live = primary?.productId ? byProduct.get(primary.productId) : undefined
    const primaryLink = live ? effectiveProductLinks({
      directShopeeLink: live.shopeeLink,
      directTiktokLink: live.tiktokLink,
      affiliateLinks: (affiliateByProduct.get(live.id) ?? []).flatMap((row) =>
        row.platform === 'shopee' || row.platform === 'tiktok' ? [{ platform: row.platform, link: row.link }] : [],
      ),
    }).shopee ?? '' : primary?.shopeeLink ?? ''
    return {
      contentId: item.id,
      contentCode: item.contentCode,
      productNames: selected.map((row) => row.productId ? byProduct.get(row.productId)?.name ?? row.productName : row.productName),
      productIds: selected.map((row) => row.productId).filter((id): id is string => Boolean(id)),
      primaryLink,
      captionTemplate,
      sourceAccount: sourceAccount ? toQueueAccount(sourceAccount) : null,
      identityUsername: item.accountUsername,
      accounts: targetAccounts,
      existingPlatforms: [...new Set(uploads.map((row) => row.platform))],
      today,
    }
  })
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
 * - **no TikTok Unggahan.** TikTok recording remains outstanding; other
 *   platforms can still publish independently through the chosen handle.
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
 * `validateUnggahan`'s and `parseManualTime`'s), inline in the backfill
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
 * contract as `validateUnggahan`, so the route and the form agree on one set
 * of rules.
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
  // `detectPlatformByMarker`, NOT `detectPlatform` — the same one the form
  // uses. `detectPlatform` reads the HOST only, so it returned null for a
  // bare `tiktok.com/@akun/video/1` (no scheme → `new URL` throws → caught →
  // null), which this rule then read as "not TikTok". Staff pasted the link
  // exactly as it appears, the form accepted it, and the POST refused it with
  // "Link harus berasal dari TikTok" — a message the form never shows,
  // because the form never produces it.
  //
  // `detectPlatformByMarker` also retries a scheme-less host, and additionally
  // consults the whole string for redirector links. Both are wanted here:
  // staff copy whatever the share sheet produced.
  if (detectPlatformByMarker(link) !== 'tiktok') return 'Link harus berasal dari TikTok'
  return null
}

function toQueueAccount(row: typeof accounts.$inferSelect): QueueAccount {
  return {
    id: row.id,
    username: row.username,
    platform: row.platform,
    groupName: row.groupName ?? null,
  }
}
