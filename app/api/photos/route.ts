import { NextResponse } from 'next/server'
import { desc } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDb } from '@/db'
import { photos } from '@/db/schema'
import { savePhoto, validatePhoto } from '@/lib/photos'

export const dynamic = 'force-dynamic'

export async function GET() {
  const db = await getDb()
  const all = await db.select().from(photos).orderBy(desc(photos.uploadedAt))
  return NextResponse.json({ photos: all })
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Body harus multipart form' }, { status: 400 })
  const files = form.getAll('photos').filter((f): f is File => f instanceof File)
  const links = form.getAll('links').map((v) => String(v).trim())
  if (files.length === 0) return NextResponse.json({ error: 'Tidak ada file foto' }, { status: 400 })
  if (links.length !== files.length || links.some((l) => l.length === 0)) {
    return NextResponse.json({ error: 'Setiap foto wajib punya affiliate link' }, { status: 400 })
  }

  const db = await getDb()
  const added: Array<{ id: string; filename: string; url: string; affiliateLink: string }> = []
  const errors: string[] = []
  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    const validationError = validatePhoto(file.type, file.size)
    if (validationError) {
      errors.push(`${file.name}: ${validationError}`)
      continue
    }
    const buffer = new Uint8Array(await file.arrayBuffer())
    const filename = savePhoto(buffer, file.type)
    const id = nanoid()
    await db.insert(photos).values({ id, filename, affiliateLink: links[i] })
    added.push({ id, filename, url: `/photos/${filename}`, affiliateLink: links[i] })
  }
  return NextResponse.json({ added, errors })
}
