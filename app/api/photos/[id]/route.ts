import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { photos, products } from '@/db/schema'
import { productLinkSnapshot } from '@/lib/photos'
import { deletePhoto } from '@/lib/r2'
import { requireAuth } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Auth check
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const body = (await request.json().catch(() => null)) as {
      productId?: string | null
      affiliateLink?: string
      productName?: string
      brand?: string
      picName?: string
      comment?: string
    } | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    const updates: Partial<typeof photos.$inferInsert> = {}
    if (body.affiliateLink !== undefined) updates.affiliateLink = body.affiliateLink.trim()
    if (body.productName !== undefined) updates.productName = body.productName.trim()
    if (body.brand !== undefined) updates.brand = body.brand.trim()
    if (body.picName !== undefined) updates.picName = body.picName.trim()
    // Comment is free-form and clearable, so empty string is a valid value here.
    if (body.comment !== undefined) updates.comment = body.comment.trim() || null

    const db = await getDbOrThrow()
    const photo = (await db.select().from(photos).where(eq(photos.id, id)))[0]
    if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan' }, { status: 404 })

    // Relink to a registered product: copy its links, name and brand as snapshots.
    if (body.productId !== undefined) {
      if (body.productId === null) {
        updates.productId = null
        updates.shopeeLink = null
        updates.tiktokLink = null
      } else {
        const product = (await db.select().from(products).where(eq(products.id, body.productId)))[0]
        if (!product) return NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 404 })
        Object.assign(updates, productLinkSnapshot(product))
      }
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'Tidak ada field untuk diubah' }, { status: 400 })
    }
    const hasEmpty = Object.values(updates).some((v) => typeof v === 'string' && v.length === 0)
    if (hasEmpty) return NextResponse.json({ error: 'Field tidak boleh kosong' }, { status: 400 })

    await db.update(photos).set(updates).where(eq(photos.id, id))
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Update photo failed:', error)
    return NextResponse.json({ error: 'Failed to update photo' }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Auth check
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const db = await getDbOrThrow()
    const photo = (await db.select().from(photos).where(eq(photos.id, id)))[0]
    if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan' }, { status: 404 })
    // DB first, storage second: a crash in between leaves an orphan object
    // (sweepable) instead of a DB row whose image 404s forever.
    await db.delete(photos).where(eq(photos.id, id)) // collection_photos rows cascade
    try {
      await deletePhoto(photo.filename)
    } catch (err) {
      console.error(`Orphaned storage object after photo delete: ${photo.filename}`, err)
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Delete photo failed:', error)
    return NextResponse.json({ error: 'Failed to delete photo' }, { status: 500 })
  }
}
