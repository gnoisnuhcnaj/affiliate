import { asc, desc, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { JENIS_TYPES, photoProducts, photoSlides, photos, unggahans } from '@/db/schema'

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
  picName: string
  comment: string | null
  uploadedAt: string
  /** Featured products in order; [0] is the PRIMARY product ({link}, labels). */
  products: LibraryProductRef[]
  /** Carousel slides in playback order (cover excluded). */
  slideFilenames: string[]
}

/** Every library item, newest upload first. */
export async function listLibraryItems(db: DbConnection): Promise<LibraryItemView[]> {
  const rows = await db.select().from(photos).orderBy(desc(photos.uploadedAt))
  const slides = await db.select().from(photoSlides).orderBy(asc(photoSlides.position))
  const productRows = await db.select().from(photoProducts).orderBy(asc(photoProducts.position))

  const slidesByPhoto = new Map<string, string[]>()
  for (const s of slides) {
    const list = slidesByPhoto.get(s.photoId) ?? []
    list.push(s.filename)
    slidesByPhoto.set(s.photoId, list)
  }
  const productsByPhoto = new Map<string, LibraryProductRef[]>()
  for (const r of productRows) {
    const list = productsByPhoto.get(r.photoId) ?? []
    list.push({
      productId: r.productId,
      productName: r.productName,
      brand: r.brand,
      shopeeLink: r.shopeeLink,
      tiktokLink: r.tiktokLink,
      affiliateLink: r.affiliateLink,
    })
    productsByPhoto.set(r.photoId, list)
  }

  return rows.map((p) => ({
    id: p.id,
    filename: p.filename,
    jenis: p.jenis,
    judul: p.judul,
    contentCode: p.contentCode,
    videoFilename: p.videoFilename,
    picName: p.picName,
    comment: p.comment,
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
 * Next free ID Content sequence number = max numeric prefix + 1. Global across
 * all jenis — the letter suffix is a type marker, not a separate counter.
 */
export async function nextContentCodeNumber(db: DbConnection): Promise<number> {
  const rows = await db
    .select({ max: sql<number>`coalesce(max(cast(split_part(${photos.contentCode}, '-', 1) as integer)), 0)` })
    .from(photos)
  return (rows[0]?.max ?? 0) + 1
}

/**
 * Replace an item's carousel slides wholesale (registration-style editing).
 * `slideFilenames` holds slides 2..N — the cover lives in photos.filename and
 * is untouched here. Returns dropped storage keys for bucket cleanup.
 */
export async function replacePhotoSlides(
  db: DbConnection,
  photoId: string,
  slideFilenames: string[],
): Promise<string[]> {
  const before = await db.select().from(photoSlides).where(eq(photoSlides.photoId, photoId))
  await db.delete(photoSlides).where(eq(photoSlides.photoId, photoId))
  if (slideFilenames.length > 0) {
    await db.insert(photoSlides).values(
      slideFilenames.map((filename, i) => ({
        id: nanoid(),
        photoId,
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
  comment?: string | null
  /** Reel media replacement (storage key staged via /api/videos). */
  videoFilename?: string
  /** Carousel media replacement: cover + slides 2..N, wholesale. */
  coverFilename?: string
  slideFilenames?: string[]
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
  const before = (await db.select().from(photos).where(eq(photos.id, id)))[0]
  const beforeSlides = (
    await db.select().from(photoSlides).where(eq(photoSlides.photoId, id)).orderBy(asc(photoSlides.position))
  ).map((s) => s.filename)

  const set: Record<string, unknown> = {}
  if (updates.judul !== undefined) set.judul = updates.judul?.trim() || null
  if (updates.picName !== undefined) set.picName = updates.picName.trim()
  if (updates.comment !== undefined) set.comment = updates.comment?.trim() || null
  if (updates.videoFilename !== undefined) set.videoFilename = updates.videoFilename.trim() || null
  if (Object.keys(set).length > 0) {
    await db.update(photos).set(set).where(eq(photos.id, id))
  }

  let removed: string[] = []
  if (updates.slideFilenames !== undefined || updates.coverFilename !== undefined) {
    // Cover + slides form ONE media set: diff them jointly so reordering
    // (old cover demoted to slide 2) never deletes a still-referenced key.
    const oldCover = before.filename
    const nextCover = updates.coverFilename?.trim() || oldCover

    if (nextCover !== oldCover) {
      await db.update(photos).set({ filename: nextCover }).where(eq(photos.id, id))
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
  const row = (await db.select().from(photos).where(eq(photos.id, id)))[0]
  if (!row) return { ok: true, usedBy: 0, storageKeys: [] }
  const usedBy = (await db.select({ id: unggahans.id }).from(unggahans).where(eq(unggahans.photoId, id))).length
  if (usedBy > 0) return { ok: false, usedBy, storageKeys: [] }

  const slides = await db.select().from(photoSlides).where(eq(photoSlides.photoId, id))
  await db.delete(photos).where(eq(photos.id, id)) // slides cascade

  const storageKeys = slides.map((s) => s.filename)
  if (row.filename) storageKeys.push(row.filename)
  if (row.videoFilename) storageKeys.push(row.videoFilename)
  return { ok: true, usedBy: 0, storageKeys }
}
