import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { collectionPhotos } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  const { id, photoId } = await params
  await db.delete(collectionPhotos).where(and(eq(collectionPhotos.collectionId, id), eq(collectionPhotos.photoId, photoId)))
  return NextResponse.json({ ok: true })
}
