import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { getDb } from '@/db'
import { collectionPhotos } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  const { id, photoId } = await params
  const db = await getDb()
  await db.delete(collectionPhotos).where(and(eq(collectionPhotos.collectionId, id), eq(collectionPhotos.photoId, photoId)))
  return NextResponse.json({ ok: true })
}
