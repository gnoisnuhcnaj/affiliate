import { and, asc, eq, inArray } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import {
  autoSchedulePublications,
  contentProducts,
  contents,
  productAffiliateLinks,
  products,
  type AffiliatePlatform,
} from '@/db/schema'
import { getCaptionTemplate, renderCaption } from './settings'

/**
 * The shared publication draft (CONTEXT.md, Materi Publikasi Bersama).
 *
 * One Content has ONE draft, used by every target platform. That is the whole
 * reason this module exists: before it, each queue row carried its own caption,
 * so the same Content could go out with different wording on Threads and
 * Facebook.
 *
 * Affiliate links are resolved from the registry and NEVER downgraded to a
 * product's direct catalog link. A missing affiliate link is reported so the
 * comment stage can be held, rather than quietly shipping a link that earns
 * nobody commission.
 */

/** The commerce platform whose affiliate links the shared comment carries. */
export const PUBLICATION_AFFILIATE_PLATFORM: AffiliatePlatform = 'shopee'

export interface PublicationLink {
  productId: string | null
  productName: string
  affiliateAccountId: string | null
  affiliateUrl: string
  /** True when the product has no registered affiliate link. */
  missing: boolean
}

export interface PublicationDraft {
  id: string
  contentId: string
  caption: string
  commentText: string
  revision: number
  lockedAt: string | null
}

export interface PublicationView extends PublicationDraft {
  links: PublicationLink[]
  /** Free text plus the mandatory link block — exactly what will be sent. */
  previewComment: string
  missingProducts: string[]
}

/**
 * Load the draft, creating it from the global template the first time.
 *
 * The template is rendered with an EMPTY `{link}`: affiliate links live in the
 * comment now, so baking one into the shared caption would duplicate it. If the
 * template itself contains no link placeholder, nothing is lost.
 */
export async function getOrCreatePublication(db: DbConnection, contentId: string): Promise<PublicationDraft> {
  const existing = (
    await db.select().from(autoSchedulePublications).where(eq(autoSchedulePublications.contentId, contentId)).limit(1)
  )[0]
  if (existing) return toDraft(existing)

  const item = (await db.select().from(contents).where(eq(contents.id, contentId)).limit(1))[0]
  if (!item) throw new Error('Content tidak ditemukan')

  const template = await getCaptionTemplate(db)
  const lines = await listPublicationLinks(db, contentId)
  // No link is substituted: the placeholder collapses to nothing rather than
  // leaking a product URL into copy that should carry none.
  const caption = renderCaption(template, lines.map((l) => l.productName), '').replace(/:\s*$/, '').trim()

  const created = {
    id: nanoid(),
    contentId,
    caption,
    commentText: '',
    revision: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  await db.insert(autoSchedulePublications).values(created)
  return { id: created.id, contentId, caption, commentText: '', revision: 1, lockedAt: null }
}

/**
 * The featured products and their affiliate links, in feature order.
 *
 * Read from the live relations rather than a frozen snapshot while the draft is
 * still editable, so adding or renaming a product shows up immediately.
 */
export async function listPublicationLinks(db: DbConnection, contentId: string): Promise<PublicationLink[]> {
  const featured = await db
    .select()
    .from(contentProducts)
    .where(eq(contentProducts.contentId, contentId))
    .orderBy(asc(contentProducts.position))
  const ids = featured.map((f) => f.productId).filter((id): id is string => Boolean(id))

  const live = ids.length > 0 ? await db.select().from(products).where(inArray(products.id, ids)) : []
  const byId = new Map(live.map((p) => [p.id, p]))

  const links =
    ids.length > 0
      ? await db
          .select()
          .from(productAffiliateLinks)
          .where(
            inArray(
              productAffiliateLinks.productId,
              ids,
            ),
          )
      : []
  const affiliateByProduct = new Map(
    links.filter((l) => l.platform === PUBLICATION_AFFILIATE_PLATFORM).map((l) => [l.productId, l]),
  )

  return featured.map((entry) => {
    const product = entry.productId ? byId.get(entry.productId) : undefined
    // Registry wins over the snapshot name (ADR-0001): a rename must propagate.
    const productName = product?.name ?? entry.productName
    const affiliate = entry.productId ? affiliateByProduct.get(entry.productId) : undefined
    return {
      productId: entry.productId,
      productName,
      affiliateAccountId: affiliate?.affiliateAccountId ?? null,
      affiliateUrl: affiliate?.link ?? '',
      missing: !affiliate?.link,
    }
  })
}

/**
 * Free text plus the mandatory link lines.
 *
 * Kept as a pure function so the preview the editor shows is literally the
 * string the later stages send — there is no second composition path to drift.
 */
export function composeCommentText(
  commentText: string,
  links: Array<{ productName: string; affiliateUrl: string }>,
): string {
  const usable = links.filter((l) => l.affiliateUrl.trim() !== '')
  if (usable.length === 0) return commentText.trimEnd()
  const block = usable.map((l) => `${l.productName}: ${l.affiliateUrl}`).join('\n')
  return `${commentText.trimEnd()}\n\n${block}`
}

export async function getPublicationView(db: DbConnection, contentId: string): Promise<PublicationView | null> {
  const draft = await getOrCreatePublication(db, contentId)
  const links = await listPublicationLinks(db, contentId)
  return {
    ...draft,
    links,
    previewComment: composeCommentText(draft.commentText, links.filter((l) => !l.missing)),
    missingProducts: links.filter((l) => l.missing).map((l) => l.productName),
  }
}

/**
 * Save the shared copy, guarded by the revision the client last read.
 *
 * The comparison happens in the UPDATE's own WHERE clause rather than as a
 * read-then-write, because two staff hitting save together would both pass a
 * separate read and the second would silently discard the first.
 */
export async function savePublication(
  db: DbConnection,
  contentId: string,
  input: { caption: string; commentText: string; expectedRevision: number },
): Promise<PublicationDraft> {
  const current = await getOrCreatePublication(db, contentId)
  // Checked before the write, not after: an UPDATE that matches nothing cannot
  // say whether it was refused for being stale or for being locked, and telling
  // those two apart is the difference between "reload and retry" and "stop".
  if (current.lockedAt) throw new Error('Materi publikasi sudah terkunci dan tidak bisa diubah')

  const updated = await db
    .update(autoSchedulePublications)
    .set({
      caption: input.caption,
      commentText: input.commentText,
      revision: input.expectedRevision + 1,
      updatedAt: new Date().toISOString(),
    })
    .where(
      and(eq(autoSchedulePublications.contentId, contentId), eq(autoSchedulePublications.revision, input.expectedRevision)),
    )
    .returning()

  if (updated.length === 0) {
    // The lock was checked above, so a zero-row UPDATE here is the stale case.
    throw new Error('Materi publikasi sudah berubah — muat ulang lalu simpan lagi')
  }
  return toDraft(updated[0]!)
}

function toDraft(row: typeof autoSchedulePublications.$inferSelect): PublicationDraft {
  return {
    id: row.id,
    contentId: row.contentId,
    caption: row.caption,
    commentText: row.commentText,
    revision: row.revision,
    lockedAt: row.lockedAt,
  }
}
