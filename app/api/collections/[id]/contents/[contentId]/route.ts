import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { collectionContents } from '@/db/schema'
import { requireRole } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; contentId: string }> }) {
  try {
    // Auth check
    const auth = await requireRole('editor')
    if (!auth.ok) return auth.response

    const { id, contentId } = await params
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    await db.delete(collectionContents).where(and(eq(collectionContents.collectionId, id), eq(collectionContents.contentId, contentId)))
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Delete photo from collection failed:', error)
    return NextResponse.json({ error: 'Failed to remove photo' }, { status: 500 })
  }
}
