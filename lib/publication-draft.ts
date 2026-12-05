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
  type CommentBlock,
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
  /** Registry brand, so the UI can group a cart list by it (2026-09-24). */
  brand: string
  affiliateAccountId: string | null
  affiliateUrl: string
  /** True when the product has no registered affiliate link. */
  missing: boolean
}

export interface PublicationDraft {
  id: string
  contentId: string
  caption: string
  /** Plain text kept for drafts predating the block model. */
  commentText: string
  /** Ordered text/link blocks — the current model. Empty means legacy. */
  commentBlocks: CommentBlock[]
  revision: number
  lockedAt: string | null
}

export interface PublicationView extends PublicationDraft {
  links: PublicationLink[]
  /** Free text plus the mandatory link block — exactly what will be sent. */
  previewComment: string
  missingProducts: string[]
  /** Rendered global caption template for 1-click "Isi dari Template" in the editor. */
  templateCaption?: string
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
  return { id: created.id, contentId, caption, commentText: '', commentBlocks: [], revision: 1, lockedAt: null }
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
      brand: product?.brand ?? '',
      affiliateAccountId: affiliate?.affiliateAccountId ?? null,
      affiliateUrl: affiliate?.link ?? '',
      missing: !affiliate?.link,
    }
  })
}

/**
 * Assemble the comment that will actually be sent, block by block.
 *
 * A `links` block carries no URL — only which product it stands for. The URLs
 * are expanded from the registry here, so a link fixed in the registry is what
 * goes out even if this draft predates the fix, and no edit can delete one.
 *
 * Text blocks render in their stored order, so free text can sit before,
 * BETWEEN, and after the links: name one product per links block to interleave
 * them, or leave `productId` unset for the whole list at once.
 *
 * Kept as a pure function so the preview the editor shows is literally the
 * string the later stages send — there is no second composition path to drift.
 */
export function composeCommentBlocks(
  blocks: CommentBlock[],
  links: Array<{ productName: string; affiliateUrl: string } & { productId?: string | null }>,
  legacyCommentText: string = '',
): string {
  const usable = links.filter((l) => l.affiliateUrl.trim() !== '')
  const line = (l: { productName: string; affiliateUrl: string }) => `${l.productName}: ${l.affiliateUrl}`
  const allBlock = usable.map(line).join('\n')

  // No blocks yet means a draft written before this model existed; its plain
  // text still composes the way it always did.
  if (blocks.length === 0) {
    return [legacyCommentText.trimEnd(), allBlock].filter((s) => s !== '').join('\n\n')
  }

  const parts: string[] = []
  let emitted = new Set<string | null>()
  for (const item of blocks) {
    if (item.kind === 'text') {
      const value = item.value.trim()
      if (value !== '') parts.push(value)
      continue
    }
    const block = item.productId
      ? usable
          .filter((l) => l.productId === item.productId)
          .map(line)
          .join('\n')
      : allBlock
    // An empty link list renders nothing rather than a blank gap, so a comment
    // composed before any product was attached still reads cleanly.
    if (block !== '') parts.push(block)
    if (item.productId) emitted.add(item.productId)
    else emitted = new Set(usable.map((l) => l.productId ?? null))
  }

  // The links are mandatory, so any the blocks never named are appended rather
  // than dropped. Without this, losing a chip in the editor — or a product added
  // to the Content after the comment was written — would send a comment that
  // earns nobody commission.
  const leftover = usable
    .filter((l) => !emitted.has(l.productId ?? null))
    .map(line)
    .join('\n')
  if (leftover !== '') parts.push(leftover)

  return parts.join('\n\n')
}

/**
 * The blocks to edit for a draft that may predate the block model.
 *
 * A stored list is used as-is. When there is none, the draft's plain text
 * becomes the opening text block and the links follow it — which is exactly how
 * that comment composes today, so nothing the operator wrote disappears and
 * nothing has to be retyped before arranging it.
 *
 * This lives in `lib/` rather than the editor component: it is pure logic, and
 * no test in this repo can render a component.
 */
export function seedCommentBlocks(
  stored: CommentBlock[] | undefined,
  legacyCommentText: string | undefined,
): CommentBlock[] {
  if (stored && stored.length > 0) return stored
  const text = legacyCommentText?.trim() ?? ''
  return text === '' ? [{ kind: 'links' }] : [{ kind: 'text', value: text }, { kind: 'links' }]
}

/**
 * Keep only well-formed blocks, preserving their order.
 *
 * Returns null when nothing usable was supplied, so a caller that sends no
 * blocks leaves the stored list alone instead of wiping it.
 *
 * A `links` block carries no URL by design — a client cannot smuggle a link
 * into the comment, it can only say where the registry's links belong.
 */
export function sanitizeCommentBlocks(input: unknown): CommentBlock[] | null {
  if (!Array.isArray(input)) return null
  const out: CommentBlock[] = []
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as { kind?: unknown; value?: unknown; productId?: unknown }
    if (item.kind === 'links') {
      // Only the reference is kept — never a URL. A client may say WHICH
      // product's link belongs here, not what that link is.
      const productId = typeof item.productId === 'string' ? item.productId : null
      out.push(productId ? { kind: 'links', productId } : { kind: 'links' })
      continue
    }
    if (item.kind === 'text' && typeof item.value === 'string') {
      out.push({ kind: 'text', value: item.value })
    }
  }
  return out.length > 0 ? out : null
}

export async function getPublicationView(db: DbConnection, contentId: string): Promise<PublicationView | null> {
  const draft = await getOrCreatePublication(db, contentId)
  const [links, template] = await Promise.all([
    listPublicationLinks(db, contentId),
    getCaptionTemplate(db),
  ])
  const templateCaption = renderCaption(template, links.map((l) => l.productName), '').replace(/:\s*$/, '').trim()
  return {
    ...draft,
    links,
    previewComment: composeCommentBlocks(
      draft.commentBlocks,
      links.filter((l) => !l.missing),
      draft.commentText,
    ),
    missingProducts: links.filter((l) => l.missing).map((l) => l.productName),
    templateCaption,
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
  input: {
    caption: string
    commentText: string
    commentBlocks?: CommentBlock[]
    expectedRevision: number
  },
): Promise<PublicationDraft> {
  // Checked before the write, not after: an UPDATE that matches nothing cannot
  // say whether it was refused for being stale, and telling that apart is the
  // difference between "reload and retry" and "stop".
  await getOrCreatePublication(db, contentId)

  // Only well-formed blocks are stored: a malformed list would silently drop the
  // links at send time, which is the one thing this model must not do.
  const blocks = sanitizeCommentBlocks(input.commentBlocks)

  // The lock is CLEARED in this same UPDATE rather than by calling
  // `unlockPublication` first: that helper bumps the revision, which would make
  // the caller's `expectedRevision` stale before the real write and turn every
  // save of a locked draft into "reload and retry". Clearing it here keeps the
  // revision arithmetic to the single increment below.
  const updated = await db
    .update(autoSchedulePublications)
    .set({
      caption: input.caption,
      commentText: input.commentText,
      ...(blocks ? { commentBlocks: blocks } : {}),
      lockedAt: null,
      lockedByMemberId: null,
      snapshot: null,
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

/**
 * Release a locked draft so its copy can be edited again.
 *
 * This is an admin action, and a deliberate escape hatch rather than a normal
 * editing step: once a platform has published, the stored copy no longer matches
 * what went out, so unlocking is how a mistake is corrected — not how copy is
 * routinely revised.
 *
 * The revision is bumped so anyone still holding the locked draft is refused
 * instead of writing over the freshly unlocked one.
 */
export async function unlockPublication(
  db: DbConnection,
  contentId: string,
): Promise<PublicationDraft> {
  const current = await getOrCreatePublication(db, contentId)
  if (!current.lockedAt) return current

  const updated = await db
    .update(autoSchedulePublications)
    .set({
      lockedAt: null,
      lockedByMemberId: null,
      snapshot: null,
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(autoSchedulePublications.contentId, contentId))
    .returning()

  const [row] = updated
  return row ? toDraft(row) : { ...current, lockedAt: null }
}

function toDraft(row: typeof autoSchedulePublications.$inferSelect): PublicationDraft {
  return {
    id: row.id,
    contentId: row.contentId,
    caption: row.caption,
    commentText: row.commentText,
    commentBlocks: row.commentBlocks,
    revision: row.revision,
    lockedAt: row.lockedAt,
  }
}
