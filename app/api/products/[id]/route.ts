import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { photos, productPhotos, products } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'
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

    if (Object.keys(updates).length === 0) return NextResponse.json({ ok: true })

    const db = await getDbOrThrow()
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
