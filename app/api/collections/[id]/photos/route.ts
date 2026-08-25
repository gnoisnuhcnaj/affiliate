import { NextResponse } from 'next/server'
import { and, eq, inArray } from 'drizzle-orm'
import { type DbConnection, getDbOrThrow } from '@/db'
import { collectionPhotos, photos } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Auth check
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const body = (await request.json().catch(() => null)) as { photoIds?: string[] } | null
    if (!body?.photoIds || body.photoIds.length === 0) {
      return NextResponse.json({ error: 'Pilih minimal satu foto' }, { status: 400 })
    }
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    const typedDb = db as DbConnection

    // Albums feed the agent pipeline: only single photos may join. Unknown ids
    // fail here too (they are simply not in the valid set).
    const candidates = await typedDb.select({ id: photos.id, jenis: photos.jenis }).from(photos).where(inArray(photos.id, body.photoIds))
    const validIds = new Set(candidates.filter((c) => c.jenis === 'single_photo').map((c) => c.id))
    if (body.photoIds.some((photoId) => !validIds.has(photoId))) {
      return NextResponse.json({ error: 'Hanya Single Photo yang bisa dimasukkan ke album' }, { status: 400 })
    }

    const existing = await typedDb.select().from(collectionPhotos).where(eq(collectionPhotos.collectionId, id))
    const existingPhotoIds = new Set(existing.map((e: typeof collectionPhotos.$inferSelect) => e.photoId))
    let nextPosition = existing.length === 0 ? 0 : Math.max(...existing.map((e: typeof collectionPhotos.$inferSelect) => e.position)) + 1

    let added = 0
    let skipped = 0
    for (const photoId of body.photoIds) {
      if (existingPhotoIds.has(photoId)) {
        skipped += 1
        continue
      }
      await db.insert(collectionPhotos).values({ collectionId: id, photoId, position: nextPosition })
      nextPosition += 1
      added += 1
    }
    return NextResponse.json({ added, skipped })
  } catch (error) {
    console.error('Add photos failed:', error)
    return NextResponse.json({ error: 'Failed to add photos' }, { status: 500 })
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Auth check
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const body = (await request.json().catch(() => null)) as { photos?: Array<{ photoId: string; position: number }> } | null
    if (!body?.photos) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    const typedDb = db as DbConnection
    for (const item of body.photos) {
      await typedDb
        .update(collectionPhotos)
        .set({ position: item.position })
        .where(and(eq(collectionPhotos.photoId, item.photoId), eq(collectionPhotos.collectionId, id)))
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Update photo positions failed:', error)
    return NextResponse.json({ error: 'Failed to update positions' }, { status: 500 })
  }
}
