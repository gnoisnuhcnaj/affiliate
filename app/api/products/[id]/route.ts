import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import { photos, productPhotos, products } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'
import { countUnggahanReferences } from '@/lib/api-products'
import { deletePhoto } from '@/lib/r2'

export const dynamic = 'force-dynamic'

/** Edit registry fields: name, brand, PIC, and the direct catalog links. No photo replacement. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const body = (await request.json().catch(() => null)) as {
      name?: string
      brand?: string
      picName?: string
      shopeeLink?: string
      tiktokLink?: string | null
      photoOrder?: string[]
    } | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    const updates: Record<string, unknown> = {}
    if (body.name !== undefined) {
      if (!body.name.trim()) return NextResponse.json({ error: 'Nama produk wajib diisi' }, { status: 400 })
      updates.name = body.name.trim()
    }
    if (body.brand !== undefined) {
      if (!body.brand.trim()) return NextResponse.json({ error: 'Nama brand wajib diisi' }, { status: 400 })
      updates.brand = body.brand.trim()
    }
    if (body.picName !== undefined) {
      if (!body.picName.trim()) return NextResponse.json({ error: 'PIC wajib diisi' }, { status: 400 })
      updates.picName = body.picName.trim()
    }
    if (body.shopeeLink !== undefined) {
      if (!body.shopeeLink.trim()) return NextResponse.json({ error: 'Link produk Shopee wajib diisi' }, { status: 400 })
      updates.shopeeLink = body.shopeeLink.trim()
    }
    if (body.tiktokLink !== undefined) updates.tiktokLink = body.tiktokLink?.trim() || null

    const db = await getDbOrThrow()

    // Reorder the product's OWN photos (cover + extra registration slides).
    // photoOrder[0] becomes the new cover; the rest get positions 1..N in
    // the given order. Gallery-linked photos are NOT reorderable — they must
    // not appear here (their order is derived, and they can never be a
    // cover: products.photoFilename must stay a product-owned object).
    if (body.photoOrder !== undefined) {
      const product = (await db.select().from(products).where(eq(products.id, id)))[0]
      if (!product) return NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 404 })
      const extraRows = await db
        .select({ filename: productPhotos.filename })
        .from(productPhotos)
        .where(eq(productPhotos.productId, id))
      const ownSet = new Set([product.photoFilename, ...extraRows.map((r) => r.filename)])
      const order = body.photoOrder
      const valid =
        Array.isArray(order) &&
        order.length === ownSet.size &&
        new Set(order).size === order.length &&
        order.every((f) => ownSet.has(f))
      if (!valid) return NextResponse.json({ error: 'Urutan foto tidak valid' }, { status: 400 })
      updates.photoFilename = order[0]
      // Rewrite the extra rows wholesale: same filenames, new positions. The
      // old cover (now an extra when swapped) gains a row; the promoted
      // extra loses its. Storage objects are untouched — same keys.
      const newExtras = order.slice(1)
      await db.transaction(async (tx) => {
        if (Object.keys(updates).length > 0) {
          await tx.update(products).set(updates).where(eq(products.id, id))
        }
        await tx.delete(productPhotos).where(eq(productPhotos.productId, id))
        if (newExtras.length > 0) {
          await tx.insert(productPhotos).values(
            newExtras.map((filename, i) => ({ id: nanoid(), productId: id, filename, position: i + 1 })),
          )
        }
      })
      const row = (await db.select().from(products).where(eq(products.id, id)))[0]
      return NextResponse.json({ ok: true, product: row })
    }

    if (Object.keys(updates).length === 0) return NextResponse.json({ ok: true })

    await db.update(products).set(updates).where(eq(products.id, id))
    const row = (await db.select().from(products).where(eq(products.id, id)))[0]
    if (!row) return NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 404 })
    return NextResponse.json({ ok: true, product: row })
  } catch (error) {
    console.error('PATCH product failed:', error)
    return NextResponse.json({ error: 'Failed to update product' }, { status: 500 })
  }
}

/**
 * Delete the product and its storage object. Gallery photos survive — they
 * only lose their productId reference (FK is SET NULL by photos.productId).
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const db = await getDbOrThrow()
    const product = (await db.select().from(products).where(eq(products.id, id)))[0]
    if (!product) return NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 404 })

    // Unggahan rows are historical marketing facts — a referenced product
    // cannot be deleted; remove it from the unggahan selection first.
    const usedBy = await countUnggahanReferences(db, id)
    if (usedBy > 0) {
      return NextResponse.json(
        { error: 'Produk masih dipakai di halaman Uploaded — hapus dari daftar produk unggahannya dulu' },
        { status: 409 },
      )
    }

    // FK photos.product_id is ON DELETE no action: release the reference
    // first so gallery photos survive as standalone photos (ADR-0003).
    await db.update(photos).set({ productId: null }).where(eq(photos.productId, id))
    // Extra registration slides are product-ONLY: their rows cascade away with
    // the product, so grab their storage keys before deleting.
    const extraRows = await db
      .select({ filename: productPhotos.filename })
      .from(productPhotos)
      .where(eq(productPhotos.productId, id))
    await db.delete(products).where(eq(products.id, id))
    await deletePhoto(product.photoFilename).catch((error) => console.error('Failed to delete product photo object:', error))
    for (const row of extraRows) {
      await deletePhoto(row.filename).catch((error) => console.error('Failed to delete product photo object:', error))
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('DELETE product failed:', error)
    return NextResponse.json({ error: 'Failed to delete product' }, { status: 500 })
  }
}
