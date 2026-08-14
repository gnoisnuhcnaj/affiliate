import { NextResponse } from 'next/server'
import { asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { collections, photos, postings, tasks } from '@/db/schema'
import { generateTasks } from '@/lib/task-generation'
import { deletePhotoFile } from '@/lib/photos'

export const dynamic = 'force-dynamic'

type PatchBody = {
  name?: string
  captionTemplate?: string
  affiliateLink?: string
  status?: 'active' | 'paused'
  notes?: string
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const collection = await db.select().from(collections).where(eq(collections.id, id)).get()
  if (!collection) return NextResponse.json({ error: 'Koleksi tidak ditemukan' }, { status: 404 })
  const photoRows = await db.select().from(photos).where(eq(photos.collectionId, id)).orderBy(asc(photos.position))
  return NextResponse.json({ collection, photos: photoRows })
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as PatchBody | null
  if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

  const existing = await db.select().from(collections).where(eq(collections.id, id)).get()
  if (!existing) return NextResponse.json({ error: 'Koleksi tidak ditemukan' }, { status: 404 })

  const updates: Partial<typeof collections.$inferInsert> = { updatedAt: new Date().toISOString() }
  if (body.name !== undefined) updates.name = body.name
  if (body.captionTemplate !== undefined) updates.captionTemplate = body.captionTemplate
  if (body.affiliateLink !== undefined) updates.affiliateLink = body.affiliateLink
  if (body.status !== undefined) updates.status = body.status
  if (body.notes !== undefined) updates.notes = body.notes

  await db.update(collections).set(updates).where(eq(collections.id, id))

  // A newly activated collection may unlock pending tasks for new hunts
  if (body.status === 'active' && existing.status !== 'active') {
    await generateTasks(db)
  }
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const photoRows = await db.select().from(photos).where(eq(photos.collectionId, id))
  for (const photo of photoRows) deletePhotoFile(photo.filename)
  // Remove dependent history before the collection row (FK enforcement is ON).
  await db.delete(postings).where(eq(postings.collectionId, id))
  await db.delete(tasks).where(eq(tasks.collectionId, id))
  await db.delete(collections).where(eq(collections.id, id))
  return NextResponse.json({ ok: true })
}
