import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { photos } from '@/db/schema'
import { deletePhotoFile } from '@/lib/photos'

export const dynamic = 'force-dynamic'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const photo = await db.select().from(photos).where(eq(photos.id, id)).get()
  if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan' }, { status: 404 })
  deletePhotoFile(photo.filename)
  await db.delete(photos).where(eq(photos.id, id))
  return NextResponse.json({ ok: true })
}
