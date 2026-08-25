import { asc, desc, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import {
  CONTENT_TYPES,
  contentPhotos,
  contentProducts,
  contents,
  teamMembers,
  unggahans,
} from '@/db/schema'

export interface ContentView {
  id: string
  name: string
  type: string
  photoFilename: string | null
  videoFilename: string | null
  /** Carousel slides in playback order. */
  slideFilenames: string[]
  productIds: string[]
  gdriveLink: string | null
  picId: string
  picName: string | null
  notes: string | null
  /** Auto-recorded at registration — semantically the "editing done" date. */
  createdAt: string
}

/** All registered Contents, newest first. */
export async function listContents(db: DbConnection): Promise<ContentView[]> {
  const rows = await db.select().from(contents).orderBy(desc(contents.createdAt))
  const slides = await db.select().from(contentPhotos).orderBy(asc(contentPhotos.position))
  const joins = await db.select().from(contentProducts)
  const pics = await db.select().from(teamMembers)

  const slidesByContent = new Map<string, string[]>()
  for (const s of slides) {
    const list = slidesByContent.get(s.contentId) ?? []
    list.push(s.filename)
    slidesByContent.set(s.contentId, list)
  }
  const productsByContent = new Map<string, string[]>()
  for (const j of joins) {
    const list = productsByContent.get(j.contentId) ?? []
    list.push(j.productId)
    productsByContent.set(j.contentId, list)
  }
  const picNames = new Map(pics.map((p) => [p.id, p.name]))

  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    type: c.type,
    photoFilename: c.photoFilename,
    videoFilename: c.videoFilename,
    slideFilenames: slidesByContent.get(c.id) ?? [],
    productIds: productsByContent.get(c.id) ?? [],
    gdriveLink: c.gdriveLink,
    picId: c.picId,
    picName: picNames.get(c.picId) ?? null,
    notes: c.notes,
    createdAt: c.createdAt,
  }))
}

/** Indonesian error message, or null when the input is valid. Pure — no DB access. */
export function validateContent(body: {
  name?: string
  type?: string
  photoFilename?: string | null
  videoFilename?: string | null
  slides?: string[] | null
  picId?: string | null
}): string | null {
  if (!body.name?.trim()) return 'Nama wajib diisi'
  if (!(CONTENT_TYPES as readonly string[]).includes(body.type?.trim() ?? '')) {
    return 'Jenis harus single_photo, carousel, atau reel'
  }
  if (body.type === 'single_photo' && !body.photoFilename?.trim()) return 'Single photo wajib punya 1 foto'
  if (body.type === 'carousel' && !(body.slides && body.slides.length > 0)) return 'Carousel wajib punya minimal 1 slide'
  if (body.type === 'reel' && !body.videoFilename?.trim()) return 'Reel wajib punya file video'
  if ((body.type === 'single_photo' || body.type === 'carousel') && body.videoFilename?.trim()) {
    return 'Hanya reel yang boleh membawa video'
  }
  if (!body.picId?.trim()) return 'PIC wajib dipilih'
  return null
}

/** DB-backed rule the pure validator cannot check: PIC must be an active staff member. */
export async function validatePicIsStaff(db: DbConnection, picId: string): Promise<string | null> {
  const member = (await db.select().from(teamMembers).where(eq(teamMembers.id, picId)).limit(1))[0]
  if (!member) return 'PIC tidak ditemukan di Tim'
  if (member.type !== 'staff' || member.status !== 'active') return 'PIC harus anggota tim bertipe staff'
  return null
}

export interface ContentInput {
  name: string
  type: string
  photoFilename?: string | null
  videoFilename?: string | null
  slides?: string[] | null
  productIds?: string[] | null
  gdriveLink?: string | null
  picId: string
  notes?: string | null
}

/**
 * Register a Content. Returns null when the PIC is not an active staff
 * member (the pure validator covers the rest before this is called).
 */
export async function createContent(db: DbConnection, input: ContentInput): Promise<string | null> {
  const picError = await validatePicIsStaff(db, input.picId)
  if (picError) return null
  const id = nanoid()
  await db.insert(contents).values({
    id,
    name: input.name.trim(),
    type: input.type.trim(),
    photoFilename: input.photoFilename?.trim() || null,
    videoFilename: input.videoFilename?.trim() || null,
    gdriveLink: input.gdriveLink?.trim() || null,
    picId: input.picId,
    notes: input.notes?.trim() || null,
  })
  const slides = input.slides ?? []
  if (slides.length > 0) {
    await db.insert(contentPhotos).values(
      slides.map((filename, i) => ({ id: nanoid(), contentId: id, filename, position: i + 1 })),
    )
  }
  const productIds = input.productIds ?? []
  if (productIds.length > 0) {
    await db.insert(contentProducts).values(productIds.map((productId) => ({ contentId: id, productId })))
  }
  return id
}

/**
 * Update a Content. Media sets (slides / products) are replaced wholesale when
 * provided — registration-style editing, not per-slide surgery. Returns the
 * storage keys this content no longer references so the caller can delete the
 * now-orphaned objects from the bucket.
 */
export async function updateContent(
  db: DbConnection,
  id: string,
  updates: Partial<Omit<ContentInput, 'type'>>,
): Promise<string[]> {
  const before = (await db.select().from(contents).where(eq(contents.id, id)))[0]
  const beforeSlides = await db.select().from(contentPhotos).where(eq(contentPhotos.contentId, id))

  const set: Record<string, unknown> = {}
  if (updates.name !== undefined) set.name = updates.name.trim()
  if (updates.photoFilename !== undefined) set.photoFilename = updates.photoFilename?.trim() || null
  if (updates.videoFilename !== undefined) set.videoFilename = updates.videoFilename?.trim() || null
  if (updates.gdriveLink !== undefined) set.gdriveLink = updates.gdriveLink?.trim() || null
  if (updates.picId !== undefined) set.picId = updates.picId
  if (updates.notes !== undefined) set.notes = updates.notes?.trim() || null
  if (Object.keys(set).length > 0) {
    await db.update(contents).set(set).where(eq(contents.id, id))
  }

  if (updates.slides !== undefined) {
    const nextSlides = updates.slides ?? []
    await db.delete(contentPhotos).where(eq(contentPhotos.contentId, id))
    if (nextSlides.length > 0) {
      await db.insert(contentPhotos).values(
        nextSlides.map((filename, i) => ({ id: nanoid(), contentId: id, filename, position: i + 1 })),
      )
    }
  }
  if (updates.productIds !== undefined) {
    const nextProductIds = updates.productIds ?? []
    await db.delete(contentProducts).where(eq(contentProducts.contentId, id))
    if (nextProductIds.length > 0) {
      await db.insert(contentProducts).values(nextProductIds.map((productId) => ({ contentId: id, productId })))
    }
  }

  // Diff old vs new media references — dropped files become bucket deletions.
  const removed: string[] = []
  const keptSlides = new Set(updates.slides ?? beforeSlides.map((s) => s.filename))
  for (const slide of beforeSlides) {
    if (!keptSlides.has(slide.filename)) removed.push(slide.filename)
  }
  if (updates.photoFilename !== undefined && before.photoFilename && updates.photoFilename !== before.photoFilename) {
    removed.push(before.photoFilename)
  }
  if (updates.videoFilename !== undefined && before.videoFilename && updates.videoFilename !== before.videoFilename) {
    removed.push(before.videoFilename)
  }
  return removed
}

/**
 * Delete a Content. Refused while any Unggahan still references it — the
 * publication history must not dangle. On success returns every storage key
 * the content owned (cover, video, slides) so the caller can clean the bucket
 * after the DB row is gone.
 */
export async function deleteContent(
  db: DbConnection,
  id: string,
): Promise<{ ok: boolean; usedBy: number; storageKeys: string[] }> {
  const row = (await db.select().from(contents).where(eq(contents.id, id)))[0]
  if (!row) return { ok: true, usedBy: 0, storageKeys: [] }
  const usedBy = (await db.select({ id: unggahans.id }).from(unggahans).where(eq(unggahans.contentId, id))).length
  if (usedBy > 0) return { ok: false, usedBy, storageKeys: [] }

  const slides = await db.select().from(contentPhotos).where(eq(contentPhotos.contentId, id))
  await db.delete(contents).where(eq(contents.id, id)) // children cascade

  const storageKeys = slides.map((s) => s.filename)
  if (row.photoFilename) storageKeys.push(row.photoFilename)
  if (row.videoFilename) storageKeys.push(row.videoFilename)
  return { ok: true, usedBy: 0, storageKeys }
}
