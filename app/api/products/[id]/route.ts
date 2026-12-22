import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import { productPhotos, products, teamMembers } from '@/db/schema'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { countUnggahanReferences } from '@/lib/api-products'
import { platformLinkError } from '@/lib/products'
import { memberNameMap, picDisplayName } from '@/lib/pic'
import { deletePhoto } from '@/lib/r2'

export const dynamic = 'force-dynamic'

/** Edit registry fields and commit the product-owned photo order and removals. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePagePermission('/brand-product', 'edit')
    if (!auth.ok) return auth.response
    const fetchSite = request.headers.get('sec-fetch-site')
    if (
      (request.headers.has('origin') ||
        request.headers.has('cookie') ||
        (fetchSite !== null && fetchSite !== 'same-origin')) &&
      !sameOriginMutation(request)
    ) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }

    const { id } = await params
    const body = (await request.json().catch(() => null)) as {
      name?: string
      brand?: string
      picMemberId?: string
      shopeeLink?: string
      tiktokLink?: string | null
      photoOrder?: string[]
      removedPhotos?: string[]
    } | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })
    if (body.removedPhotos !== undefined && body.photoOrder === undefined) {
      return NextResponse.json({ error: 'Urutan foto wajib disertakan saat menghapus foto' }, { status: 400 })
    }

    const db = await getDbOrThrow()

    const updates: Record<string, unknown> = {}
    if (body.name !== undefined) {
      if (!body.name.trim()) return NextResponse.json({ error: 'Nama produk wajib diisi' }, { status: 400 })
      updates.name = body.name.trim()
    }
    if (body.brand !== undefined) {
      if (!body.brand.trim()) return NextResponse.json({ error: 'Nama brand wajib diisi' }, { status: 400 })
      updates.brand = body.brand.trim()
    }
    if (body.picMemberId !== undefined) {
      const memberId = body.picMemberId.trim()
      if (!memberId) return NextResponse.json({ error: 'PIC wajib dipilih' }, { status: 400 })
      const member = (await db.select().from(teamMembers).where(eq(teamMembers.id, memberId)).limit(1))[0]
      if (!member) return NextResponse.json({ error: 'PIC tidak ditemukan di anggota team' }, { status: 400 })
      updates.picMemberId = member.id
      updates.picName = member.name // keep the fallback text in sync
    }
    if (body.shopeeLink !== undefined) {
      if (!body.shopeeLink.trim()) return NextResponse.json({ error: 'Link produk Shopee wajib diisi' }, { status: 400 })
      // Same content check as POST — validated here too, otherwise the rule
      // could be bypassed by editing instead of creating.
      const error = platformLinkError('shopee', body.shopeeLink)
      if (error) return NextResponse.json({ error }, { status: 400 })
      updates.shopeeLink = body.shopeeLink.trim()
    }
    if (body.tiktokLink !== undefined) {
      const trimmed = body.tiktokLink?.trim() ?? ''
      const error = platformLinkError('tiktok', trimmed)
      if (error) return NextResponse.json({ error }, { status: 400 })
      updates.tiktokLink = trimmed || null
    }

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
      const removed = body.removedPhotos ?? []
      const valid =
        Array.isArray(order) &&
        Array.isArray(removed) &&
        order.length > 0 &&
        order.length + removed.length === ownSet.size &&
        new Set([...order, ...removed]).size === ownSet.size &&
        [...order, ...removed].every((f) => ownSet.has(f))
      if (!valid) return NextResponse.json({ error: 'Urutan foto tidak valid' }, { status: 400 })
      updates.photoFilename = order[0]
      // Rewrite retained extras with their new positions. The first retained
      // photo becomes the cover; removed keys are cleaned up after commit.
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
      // Only delete objects after their references have been committed away.
      for (const filename of removed) {
        await deletePhoto(filename).catch((error) => console.error('Failed to delete product photo object:', error))
      }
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
 * Delete the product and its storage object. Library assets survive — their
 * photo_products rows lose the live reference via ON DELETE SET NULL while
 * the link-time snapshots stay for display and payload fallbacks (ADR-0008).
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!sameOriginMutation(request)) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }
    const auth = await requirePagePermission('/brand-product', 'manage')
    if (!auth.ok) return auth.response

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
