import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { collectionPhotos } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  try {
    // Auth check
    const isAuthenticated = await requireAuth(request)
    if (!isAuthenticated) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id, photoId } = await params
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    await db.delete(collectionPhotos).where(and(eq(collectionPhotos.collectionId, id), eq(collectionPhotos.photoId, photoId)))
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Delete photo from collection failed:', error)
    return NextResponse.json({ error: 'Failed to remove photo' }, { status: 500 })
  }
}
