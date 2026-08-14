import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { collections, photos } from '@/db/schema'
import { savePhoto, validatePhoto } from '@/lib/photos'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const collection = await db.select().from(collections).where(eq(collections.id, id)).get()
  if (!collection) return NextResponse.json({ error: 'Koleksi tidak ditemukan' }, { status: 404 })

  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Body harus multipart form' }, { status: 400 })
  const files = form.getAll('photos').filter((f): f is File => f instanceof File)
  if (files.length === 0) return NextResponse.json({ error: 'Tidak ada file foto' }, { status: 400 })

  const existing = await db.select().from(photos).where(eq(photos.collectionId, id))
  let nextPosition = existing.length === 0 ? 0 : Math.max(...existing.map((p) => p.position ?? -1)) + 1
  const errors: string[] = []
  let added = 0

  for (const file of files) {
    const validationError = validatePhoto(file.type, file.size)
    if (validationError) {
      errors.push(`${file.name}: ${validationError}`)
      continue
    }
    const buffer = new Uint8Array(await file.arrayBuffer())
    const filename = savePhoto(buffer, file.type)
    await db.insert(photos).values({ id: nanoid(), collectionId: id, filename, position: nextPosition })
    nextPosition += 1
    added += 1
  }
  return NextResponse.json({ added, errors })
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as { photos?: Array<{ id: string; position: number }> } | null
  if (!body?.photos) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })
  for (const item of body.photos) {
    await db
      .update(photos)
      .set({ position: item.position })
      .where(and(eq(photos.id, item.id), eq(photos.collectionId, id)))
  }
  return NextResponse.json({ ok: true })
}
