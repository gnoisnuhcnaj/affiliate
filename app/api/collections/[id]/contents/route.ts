import { NextResponse } from 'next/server'
import { and, eq, inArray } from 'drizzle-orm'
import { type DbConnection, getDbOrThrow } from '@/db'
import { collectionContents, contents } from '@/db/schema'
import { requireRole } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Auth check
    const auth = await requireRole('editor')
    if (!auth.ok) return auth.response

    const { id } = await params
    const body = (await request.json().catch(() => null)) as { contentIds?: string[] } | null
    if (!body?.contentIds || body.contentIds.length === 0) {
      return NextResponse.json({ error: 'Pilih minimal satu foto' }, { status: 400 })
    }
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    const typedDb = db as DbConnection

    // Albums feed the agent pipeline: only single contents may join. Unknown ids
    // fail here too (they are simply not in the valid set).
    const candidates = await typedDb.select({ id: contents.id, jenis: contents.jenis }).from(contents).where(inArray(contents.id, body.contentIds))
    const validIds = new Set(candidates.filter((c) => c.jenis === 'single_photo').map((c) => c.id))
    if (body.contentIds.some((contentId) => !validIds.has(contentId))) {
      return NextResponse.json({ error: 'Hanya Single Photo yang bisa dimasukkan ke album' }, { status: 400 })
    }

    const existing = await typedDb.select().from(collectionContents).where(eq(collectionContents.collectionId, id))
    const existingContentIds = new Set(existing.map((e: typeof collectionContents.$inferSelect) => e.contentId))
    let nextPosition = existing.length === 0 ? 0 : Math.max(...existing.map((e: typeof collectionContents.$inferSelect) => e.position)) + 1

    let added = 0
    let skipped = 0
    for (const contentId of body.contentIds) {
      if (existingContentIds.has(contentId)) {
        skipped += 1
        continue
      }
      await db.insert(collectionContents).values({ collectionId: id, contentId, position: nextPosition })
      nextPosition += 1
      added += 1
    }
    return NextResponse.json({ added, skipped })
  } catch (error) {
    console.error('Add contents failed:', error)
    return NextResponse.json({ error: 'Failed to add contents' }, { status: 500 })
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Auth check
    const auth = await requireRole('editor')
    if (!auth.ok) return auth.response

    const { id } = await params
    const body = (await request.json().catch(() => null)) as { contents?: Array<{ contentId: string; position: number }> } | null
    if (!body?.contents) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    const typedDb = db as DbConnection
    for (const item of body.contents) {
      await typedDb
        .update(collectionContents)
        .set({ position: item.position })
        .where(and(eq(collectionContents.contentId, item.contentId), eq(collectionContents.collectionId, id)))
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Update photo positions failed:', error)
    return NextResponse.json({ error: 'Failed to update positions' }, { status: 500 })
  }
}
