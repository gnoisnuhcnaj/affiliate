import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDb } from '@/db'
import { photos } from '@/db/schema'
import { deletePhotoFile } from '@/lib/photos'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as { affiliateLink?: string } | null
  const link = body?.affiliateLink?.trim()
  if (!link) return NextResponse.json({ error: 'Affiliate link wajib diisi' }, { status: 400 })
  const db = await getDb()
  const photo = (await db.select().from(photos).where(eq(photos.id, id)))[0]
  if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan' }, { status: 404 })
  await db.update(photos).set({ affiliateLink: link }).where(eq(photos.id, id))
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = await getDb()
  const photo = (await db.select().from(photos).where(eq(photos.id, id)))[0]
  if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan' }, { status: 404 })
  deletePhotoFile(photo.filename)
  await db.delete(photos).where(eq(photos.id, id)) // collection_photos rows cascade
  return NextResponse.json({ ok: true })
}
