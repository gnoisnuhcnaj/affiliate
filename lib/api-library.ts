import { asc, desc, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { JENIS_TYPES, contentProducts, contentSlides, contents, teamMembers, unggahans } from '@/db/schema'
import { parseCreationMethod, type CreationMethod, type MediaKind } from '@/lib/photos'
import { listContentTagDetails } from '@/lib/api-tags'
import { listCreators } from '@/lib/api-creators'
import type { RegisteredTag } from '@/lib/tag-registry'
import { normalizeUsername } from '@/lib/auto-schedule'
import { memberNameMap, picDisplayName } from './pic'
import { countActiveRowsForContent as countActiveQueueRowsForContent, deleteQueueRowsForContent } from './api-auto-schedule'

/** One featured product of a library asset — a snapshot row of photo_products (ADR-0008). */
export interface LibraryProductRef {
  productId: string | null // null once the product itself was deleted (SET NULL)
  productName: string
  brand: string
  shopeeLink: string
  tiktokLink: string | null
  affiliateLink: string
}

/** A library asset with its featured products and carousel slides aggregated in order. */
export interface LibraryItemView {
  id: string
  filename: string
  jenis: string
  judul: string | null
  /** ID Content "NNN-S/C/R" (CONTEXT.md) — server-assigned, unique, nullable on legacy rows. */
  contentCode: string | null
  videoFilename: string | null
  /** Resolved PIC display name — live member name via picMemberId, legacy picName fallback. */
  picName: string
  /** Team-member FK behind picName; null on legacy rows (and for the agent payload contract it stays optional). */
  picMemberId: string | null
  /**
   * How this asset was produced — CREATION_METHODS values, or NULL for rows
   * predating the column. Typed as the union (not `string`) so consumers get
   * exhaustiveness checking; `parseCreationMethod` is the safe way to narrow
   * the raw column if it ever arrives untyped.
   */
  creationMethod: CreationMethod | null
  creatorId?: string | null
  creatorName?: string | null
  /**
   * Free-form labels for grouping and filtering (2026-10-07). Never null: an
   * untagged Content carries `[]`, so readers never have to tell "no tags" from
   * "not loaded". Order is the operator's, not alphabetical — see lib/tags.ts.
   */
  tags: string[]
  tagIds: string[]
  tagDetails: RegisteredTag[]
  uploadedAt: string
  /** Featured products in order; [0] is the PRIMARY product ({link}, labels). */
  products: LibraryProductRef[]
  /** Carousel slides in playback order (cover excluded). */
  slideFilenames: string[]
}

/** Every library item, newest upload first. */
export async function listLibraryItems(db: DbConnection): Promise<LibraryItemView[]> {
  // All six only need `db` — fetched concurrently instead of queueing sequential
  // round-trips per call (this backs the /api/contents endpoint and agent reads).
  const [tagDetails, creatorsList, rows, slides, productRows, memberNames] = await Promise.all([
    listContentTagDetails(db),
    listCreators(db),
    db.select().from(contents).orderBy(desc(contents.uploadedAt)),
    db.select().from(contentSlides).orderBy(asc(contentSlides.position)),
    db.select().from(contentProducts).orderBy(asc(contentProducts.position)),
    memberNameMap(db),
  ])
  const creatorNames = new Map(creatorsList.map((creator) => [creator.id, creator.name]))

  const slidesByPhoto = new Map<string, string[]>()
  for (const s of slides) {
    const list = slidesByPhoto.get(s.contentId) ?? []
    list.push(s.filename)
    slidesByPhoto.set(s.contentId, list)
  }
  const productsByPhoto = new Map<string, LibraryProductRef[]>()
  for (const r of productRows) {
    const list = productsByPhoto.get(r.contentId) ?? []
    list.push({
      productId: r.productId,
      productName: r.productName,
      brand: r.brand,
      shopeeLink: r.shopeeLink,
      tiktokLink: r.tiktokLink,
      affiliateLink: r.affiliateLink,
    })
    productsByPhoto.set(r.contentId, list)
  }

  return rows.map((p) => ({
    id: p.id,
    filename: p.filename,
    jenis: p.jenis,
    judul: p.judul,
    contentCode: p.contentCode,
    videoFilename: p.videoFilename,
    picName: picDisplayName(p.picMemberId, p.picName, memberNames) ?? '',
    picMemberId: p.picMemberId,
    // Narrowed through parseCreationMethod, not cast: a `text()` column only
    // knows it holds `string`, while consumers get exhaustiveness checking on
    // the union. An unexpected value degrades to null ("Belum diisi") instead
    // of widening the type or throwing — the reader must never break on data.
    creationMethod: parseCreationMethod(p.creationMethod),
    creatorId: p.creatorId,
    creatorName: p.creatorId ? creatorNames.get(p.creatorId) ?? null : null,
    // Normalised on read as well as on write: rows written before the column
    // existed arrive as `[]`, and a hand-edited row with junk in it degrades to
    // a clean list instead of reaching the UI. The column is NOT NULL with an
    // `[]` default, so `p.tags` is always an array — the `?? []` guards the
    // type, not a nullable column.
    tags: (tagDetails.get(p.id) ?? []).map((tag) => tag.name),
    tagIds: (tagDetails.get(p.id) ?? []).map((tag) => tag.id),
    tagDetails: tagDetails.get(p.id) ?? [],
    uploadedAt: p.uploadedAt,
    products: productsByPhoto.get(p.id) ?? [],
    slideFilenames: slidesByPhoto.get(p.id) ?? [],
  }))
}

/**
 * Pure media rules for a library item of a given jenis, evaluated against its
 * would-be FINAL state (create or edit). Indonesian error message, or null.
 * Jenis itself is immutable after creation — enforced by callers.
 */
export function validateLibraryMedia(input: {
  jenis: string
  hasCover?: boolean // single/carousel: cover present
  slideTotal?: number // carousel: total slides including cover
  videoFilename?: string | null // reel: storage key of the video
}): string | null {
  if (!(JENIS_TYPES as readonly string[]).includes(input.jenis)) {
    return 'Jenis harus single_photo, carousel, atau reel'
  }
  if (input.jenis === 'single_photo' && !input.hasCover) return 'Single photo wajib punya 1 foto'
  if (input.jenis === 'carousel' && (input.slideTotal ?? 0) < 1) return 'Carousel wajib punya minimal 1 slide'
  if (input.jenis === 'reel' && !input.videoFilename?.trim()) return 'Reel wajib punya file video'
  return null
}

/**
 * Rebuild the ordered media list a client queued for one library item.
 *
 * Three parallel form fields arrive in QUEUE order — `mediaKinds` (the kind of
 * every slot), `contents` (the photo Files), `videoKeys` (the staged storage
 * keys of the video slots). Zipping them back together is the only way to keep
 * a mixed carousel (photo, video, photo…) in the exact order the user arranged,
 * since the two File lists travel separately over multipart.
 *
 * Returns null when the three lists disagree, i.e. a malformed request.
 *
 * Kept free of FormData so it can be unit-tested without a Request: callers
 * pull the three raw lists out of the form themselves.
 */
export function readMediaQueue(input: {
  kinds: string[]
  photoFiles: File[]
  videoKeys: string[]
}): Array<{ kind: MediaKind; file?: File; key?: string }> | null {
  const kinds = input.kinds.map((k) => k.trim()).filter((k) => k.length > 0)
  if (kinds.some((k) => k !== 'photo' && k !== 'video')) return null

  const media: Array<{ kind: MediaKind; file?: File; key?: string }> = []
  let photoIndex = 0
  let videoIndex = 0
  for (const kind of kinds) {
    if (kind === 'photo') {
      const file = input.photoFiles[photoIndex++]
      if (!file) return null
      media.push({ kind: 'photo', file })
    } else {
      const key = input.videoKeys[videoIndex++]
      if (!key) return null
      media.push({ kind: 'video', key })
    }
  }
  // Leftovers mean the lists disagreed on length.
  if (photoIndex !== input.photoFiles.length || videoIndex !== input.videoKeys.length) return null
  return media
}

/**
 * Next free ID Content sequence number = max numeric prefix + 1. Global across
 * all jenis — the letter suffix is a type marker, not a separate counter.
 */
export async function nextContentCodeNumber(db: DbConnection): Promise<number> {
  const [rows, result] = await Promise.all([
    db
      .select({ max: sql<number>`coalesce(max(cast(split_part(${contents.contentCode}, '-', 1) as integer)), 0)` })
      .from(contents),
    db.execute(sql`select last_value, is_called from content_code_number_seq`),
  ])
  const sequenceRows = 'rows' in result ? result.rows : result
  const sequence = (sequenceRows as Array<{ last_value: string | number; is_called: boolean }>)[0]
  const sequenceNext = Number(sequence.last_value) + (sequence.is_called ? 1 : 0)
  return Math.max((rows[0]?.max ?? 0) + 1, sequenceNext)
}

/**
 * Replace an item's carousel slides wholesale (registration-style editing).
 * `slideFilenames` holds slides 2..N — the cover lives in contents.filename and
 * is untouched here. Returns dropped storage keys for bucket cleanup.
 */
export async function replacePhotoSlides(
  db: DbConnection,
  contentId: string,
  slideFilenames: string[],
): Promise<string[]> {
  const before = await db.select().from(contentSlides).where(eq(contentSlides.contentId, contentId))
  await db.delete(contentSlides).where(eq(contentSlides.contentId, contentId))
  if (slideFilenames.length > 0) {
    await db.insert(contentSlides).values(
      slideFilenames.map((filename, i) => ({
        id: nanoid(),
        contentId,
        filename,
        position: i + 2, // cover is position 1
      })),
    )
  }
  const kept = new Set(slideFilenames)
  return before.filter((s) => !kept.has(s.filename)).map((s) => s.filename)
}

export interface LibraryUpdateInput {
  judul?: string | null
  picName?: string
  /** PIC as team member (takes precedence over picName). Caller validates it resolves. */
  picMemberId?: string | null
  /** Reel media replacement (storage key staged via /api/videos). */
  videoFilename?: string
  /** Carousel media replacement: cover + slides 2..N, wholesale. */
  coverFilename?: string
  slideFilenames?: string[]
  /**
   * The handle this Content posts as on every platform (2026-09-26).
   *
   * Stored normalized: the `@` is dropped and the case folded, so the value the
   * chip rules compare against is the same whatever convention the operator
   * typed it in. A blank clears it, which sends every platform back to
   * "Pilih akun dulu" rather than leaving a stale name behind.
   */
  accountUsername?: string | null
}

/**
 * Update editable fields of one library item. Media sets are replaced
 * wholesale when provided; returns every storage key the item no longer
 * references so the caller can delete the orphaned objects from the bucket.
 */
export async function updateLibraryItem(
  db: DbConnection,
  id: string,
  updates: LibraryUpdateInput,
): Promise<string[]> {
  const before = (await db.select().from(contents).where(eq(contents.id, id)))[0]
  const beforeSlides = (
    await db.select().from(contentSlides).where(eq(contentSlides.contentId, id)).orderBy(asc(contentSlides.position))
  ).map((s) => s.filename)

  const set: Record<string, unknown> = {}
  if (updates.judul !== undefined) set.judul = updates.judul?.trim() || null
  if (updates.picName !== undefined) set.picName = updates.picName.trim()
  if (updates.picMemberId !== undefined) {
    set.picMemberId = updates.picMemberId
    // Keep the text column as a name fallback in sync with the FK.
    if (updates.picMemberId) {
      const member = (await db.select().from(teamMembers).where(eq(teamMembers.id, updates.picMemberId)).limit(1))[0]
      set.picName = member?.name ?? ''
    } else {
      set.picName = ''
    }
  }
  if (updates.videoFilename !== undefined) set.videoFilename = updates.videoFilename.trim() || null
  if (updates.accountUsername !== undefined) {
    set.accountUsername = normalizeUsername(updates.accountUsername ?? '') || null
  }
  if (Object.keys(set).length > 0) {
    await db.update(contents).set(set).where(eq(contents.id, id))
  }

  let removed: string[] = []
  if (updates.slideFilenames !== undefined || updates.coverFilename !== undefined) {
    // Cover + slides form ONE media set: diff them jointly so reordering
    // (old cover demoted to slide 2) never deletes a still-referenced key.
    const oldCover = before.filename
    const nextCover = updates.coverFilename?.trim() || oldCover

    if (nextCover !== oldCover) {
      await db.update(contents).set({ filename: nextCover }).where(eq(contents.id, id))
      removed.push(oldCover)
    }
    const replaced = await replacePhotoSlides(db, id, updates.slideFilenames ?? beforeSlides)
    removed = removed.concat(replaced)

    const finalSet = new Set([nextCover, ...(updates.slideFilenames ?? beforeSlides)])
    removed = removed.filter((key) => !finalSet.has(key))
  }

  if (updates.videoFilename !== undefined && before.videoFilename && before.videoFilename !== updates.videoFilename.trim()) {
    removed.push(before.videoFilename)
  }
  return removed
}

/**
 * Delete a library item. Refused while any Unggahan still references it — the
 * publication history must not dangle. On success returns every storage key
 * the item owned (cover, slides, video) so the caller can clean the bucket
 * after the DB row is gone.
 */
export async function deleteLibraryItem(
  db: DbConnection,
  id: string,
): Promise<{ ok: boolean; usedBy: number; storageKeys: string[] }> {
  const row = (await db.select().from(contents).where(eq(contents.id, id)))[0]
  if (!row) return { ok: true, usedBy: 0, storageKeys: [] }
  const usedBy = (await db.select({ id: unggahans.id }).from(unggahans).where(eq(unggahans.contentId, id))).length
  if (usedBy > 0) return { ok: false, usedBy, storageKeys: [] }

  // An unfinished Auto Schedule row is work someone already approved. Deleting
  // the Content would discard that approval with no trace, so refuse — same
  // reasoning as the Unggahan guard above. Completed rows do NOT block: they
  // are history, and counting them would make old Content undeletable forever.
  const queued = await countActiveQueueRowsForContent(db, id)
  if (queued > 0) return { ok: false, usedBy: queued, storageKeys: [] }

  const slides = await db.select().from(contentSlides).where(eq(contentSlides.contentId, id))
  // The queue FK is RESTRICT, so finished rows have to go explicitly. Only
  // completed rows can still be here at this point — anything active returned
  // early above, so this never discards work someone approved.
  await deleteQueueRowsForContent(db, id)
  await db.delete(contents).where(eq(contents.id, id)) // slides cascade

  const storageKeys = slides.map((s) => s.filename)
  if (row.filename) storageKeys.push(row.filename)
  if (row.videoFilename) storageKeys.push(row.videoFilename)
  return { ok: true, usedBy: 0, storageKeys }
}
