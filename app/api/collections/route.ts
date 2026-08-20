import { NextResponse } from 'next/server'
import { asc, desc, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { type DbConnection, getDbOrThrow } from '@/db'
import { collectionPhotos, collections, postings } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    const typedDb = db as DbConnection
    const all = await typedDb.select().from(collections).orderBy(desc(collections.createdAt))
    const joinRows = await typedDb.select().from(collectionPhotos).orderBy(asc(collectionPhotos.position))
    const countRows = await typedDb
      .select({ collectionId: postings.collectionId, count: sql<number>`count(*)` })
      .from(postings)
      .groupBy(postings.collectionId)
    const countByCollection = new Map(countRows.map((r: { collectionId: string; count: number }) => [r.collectionId, Number(r.count)]))

    const result = all.map((c: typeof collections.$inferSelect) => {
      const album = joinRows.filter((j: typeof collectionPhotos.$inferSelect) => j.collectionId === c.id)
      return {
        id: c.id,
        name: c.name,
        status: c.status,
        createdAt: c.createdAt,
        photoCount: album.length,
        thumbnailPhotoId: album[0]?.photoId ?? null,
        postingsCount: countByCollection.get(c.id) ?? 0,
      }
    })
    return NextResponse.json({ collections: result })
  } catch (error) {
    console.error('GET collections failed:', error)
    return NextResponse.json({ error: 'Failed to fetch collections' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    // Auth check for write operation
    const isAuthenticated = await requireAuth(request)
    if (!isAuthenticated) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = (await request.json().catch(() => null)) as {
      name?: string
      captionTemplate?: string
      notes?: string
    } | null
    if (!body?.name?.trim() || !body.captionTemplate?.trim()) {
      return NextResponse.json({ error: 'Nama dan caption template wajib diisi' }, { status: 400 })
    }
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    const typedDb = db as DbConnection
    const id = nanoid()
    await typedDb.insert(collections).values({
      id,
      name: body.name.trim(),
      captionTemplate: body.captionTemplate.trim(),
      notes: body.notes ?? null,
    })
    return NextResponse.json({ id })
  } catch (error) {
    console.error('POST collections failed:', error)
    return NextResponse.json({ error: 'Failed to create collection' }, { status: 500 })
  }
}
