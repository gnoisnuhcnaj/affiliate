import { NextResponse } from 'next/server'
import { desc, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import { productPhotos, products } from '@/db/schema'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { finalProductObjectKey } from '@/lib/media-object-key'
import { extensionFor, validatePhoto } from '@/lib/photos'
import { r2Configured, uploadPhoto } from '@/lib/r2'

export const dynamic = 'force-dynamic'

/**
 * Append one photo to an existing product's own slides (cover + extras).
 *
 * Deliberately a SEPARATE endpoint rather than an extension of PATCH
 * /api/products/[id]: that route takes JSON and is called by the Content
 * drawer with `productIds`. Turning it into multipart would break that
 * caller, and mixing both body types in one handler is harder to reason
 * about than two small ones.
 *
 * Deletion is NOT handled here on purpose — removing a photo also removes its
 * object from storage, which is irreversible. That lands separately, with a
 * confirmation that names the consequence.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePagePermission('/brand-product', 'edit')
    if (!auth.ok) return auth.response

    if (!r2Configured()) {
      return NextResponse.json({ error: 'Object storage belum dikonfigurasi di server' }, { status: 503 })
    }

    const { id } = await params
    const form = await request.formData().catch(() => null)
    if (!form) return NextResponse.json({ error: 'Body harus multipart form' }, { status: 400 })

    const files = form.getAll('photos').filter((f): f is File => f instanceof File)
    if (files.length === 0) {
      return NextResponse.json({ error: 'Pilih minimal satu foto' }, { status: 400 })
    }

    for (const file of files) {
      if (file.size === 0) return NextResponse.json({ error: 'Ada foto yang kosong' }, { status: 400 })
      const error = validatePhoto(file.type, file.size)
      if (error) return NextResponse.json({ error }, { status: 400 })
    }

    const db = await getDbOrThrow()
    const product = (await db.select().from(products).where(eq(products.id, id)).limit(1))[0]
    if (!product) return NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 404 })

    // Append after the current last slide: the cover is products.photoFilename
    // and the extras carry positions 1..N, so the next slot is max(position)+1.
    const rows = await db
      .select({ position: productPhotos.position })
      .from(productPhotos)
      .where(eq(productPhotos.productId, id))
      .orderBy(desc(productPhotos.position))
      .limit(1)
    let nextPosition = (rows[0]?.position ?? 0) + 1

    const created: string[] = []
    for (const file of files) {
      const filename = finalProductObjectKey(id, nextPosition + 1, nanoid(), extensionFor(file.type))
      // uploadPhoto wants bytes, not an ArrayBuffer.
      await uploadPhoto(filename, new Uint8Array(await file.arrayBuffer()), file.type)
      await db.insert(productPhotos).values({
        id: nanoid(),
        productId: id,
        filename,
        position: nextPosition,
      })
      created.push(filename)
      nextPosition += 1
    }

    return NextResponse.json({ photos: created }, { status: 201 })
  } catch (error) {
    console.error('POST product photos failed:', error)
    return NextResponse.json({ error: 'Gagal menambahkan foto' }, { status: 500 })
  }
}
