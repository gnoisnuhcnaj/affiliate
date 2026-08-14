import { NextResponse } from 'next/server'
import { asc, desc, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { collections, photos, postings } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function GET() {
  const all = await db.select().from(collections).orderBy(desc(collections.createdAt))
  const allPhotos = await db.select().from(photos).orderBy(asc(photos.position))
  const countRows = await db
    .select({ collectionId: postings.collectionId, count: sql<number>`count(*)` })
    .from(postings)
    .groupBy(postings.collectionId)
  const countByCollection = new Map(countRows.map((r) => [r.collectionId, Number(r.count)]))

  const result = all.map((c) => {
    const colPhotos = allPhotos.filter((p) => p.collectionId === c.id)
    return {
      id: c.id,
      name: c.name,
      status: c.status,
      affiliateLink: c.affiliateLink,
      createdAt: c.createdAt,
      photoCount: colPhotos.length,
      thumbnail: colPhotos[0]?.filename ?? null,
      postingsCount: countByCollection.get(c.id) ?? 0,
    }
  })
  return NextResponse.json({ collections: result })
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    name?: string
    captionTemplate?: string
    affiliateLink?: string
    notes?: string
  } | null
  if (!body?.name?.trim() || !body.captionTemplate?.trim() || !body.affiliateLink?.trim()) {
    return NextResponse.json({ error: 'Nama, caption template, dan affiliate link wajib diisi' }, { status: 400 })
  }
  const id = nanoid()
  await db.insert(collections).values({
    id,
    name: body.name.trim(),
    captionTemplate: body.captionTemplate.trim(),
    affiliateLink: body.affiliateLink.trim(),
    notes: body.notes ?? null,
  })
  return NextResponse.json({ id })
}
