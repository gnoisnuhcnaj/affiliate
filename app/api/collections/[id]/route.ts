import { NextResponse } from 'next/server'
import { asc, eq } from 'drizzle-orm'
import { type DbConnection, getDbOrThrow } from '@/db'
import { collectionPhotos, collections, photos, postings, tasks } from '@/db/schema'
import { generateTasks } from '@/lib/task-generation'
import { requireAuth } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

type PatchBody = {
  name?: string
  captionTemplate?: string
  status?: 'active' | 'paused'
  notes?: string
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = await getDbOrThrow()
  if (!db) throw new Error('Database not available')
  const typedDb = db as DbConnection
  const collection = (await typedDb.select().from(collections).where(eq(collections.id, id)))[0]
  if (!collection) return NextResponse.json({ error: 'Koleksi tidak ditemukan' }, { status: 404 })
  const albumRows = await db
    .select({
      photoId: collectionPhotos.photoId,
      position: collectionPhotos.position,
      filename: photos.filename,
      affiliateLink: photos.affiliateLink,
    })
    .from(collectionPhotos)
    .innerJoin(photos, eq(collectionPhotos.photoId, photos.id))
    .where(eq(collectionPhotos.collectionId, id))
    .orderBy(asc(collectionPhotos.position))
  return NextResponse.json({ collection, photos: albumRows })
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Auth check
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const body = (await request.json().catch(() => null)) as PatchBody | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    const typedDb = db as DbConnection
    const existing = (await typedDb.select().from(collections).where(eq(collections.id, id)))[0]
    if (!existing) return NextResponse.json({ error: 'Koleksi tidak ditemukan' }, { status: 404 })

    const updates: Partial<typeof collections.$inferInsert> = { updatedAt: new Date().toISOString() }
    if (body.name !== undefined) updates.name = body.name
    if (body.captionTemplate !== undefined) updates.captionTemplate = body.captionTemplate
    // Runtime whitelist — a garbage status would silently drop the collection
    // from task assignment (eq(collections.status, 'active') never matches).
    if (body.status !== undefined) {
      if (body.status !== 'active' && body.status !== 'paused') {
        return NextResponse.json({ error: "Status harus 'active' atau 'paused'" }, { status: 400 })
      }
      updates.status = body.status
    }
    if (body.notes !== undefined) updates.notes = body.notes

    await typedDb.update(collections).set(updates).where(eq(collections.id, id))

    // A newly activated collection may unlock pending tasks for new hunts
    if (body.status === 'active' && existing.status !== 'active') {
      await generateTasks(typedDb)
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Update collection failed:', error)
    return NextResponse.json({ error: 'Failed to update collection' }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Auth check
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    const typedDb = db as DbConnection
    // Atomic: gallery photos stay (join rows cascade), dependent history is
    // removed in the same transaction so a crash can never leave a collection
    // alive while its posting history is already gone.
    await typedDb.transaction(async (tx) => {
      await tx.delete(postings).where(eq(postings.collectionId, id))
      await tx.delete(tasks).where(eq(tasks.collectionId, id))
      await tx.delete(collections).where(eq(collections.id, id))
    })
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Delete collection failed:', error)
    return NextResponse.json({ error: 'Failed to delete collection' }, { status: 500 })
  }
}
