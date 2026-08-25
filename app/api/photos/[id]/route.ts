import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { photoSlides, photos, products } from '@/db/schema'
import { productLinkSnapshot } from '@/lib/photos'
import { deleteLibraryItem, updateLibraryItem, validateLibraryMedia } from '@/lib/api-library'
import { deletePhoto } from '@/lib/r2'
import { requireAuth } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

/** Fields owned by the library media model — routed through updateLibraryItem. */
const LIBRARY_KEYS = ['judul', 'gdriveLink', 'picName', 'comment', 'videoFilename', 'coverFilename', 'slideFilenames'] as const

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
      comment?: string | null
      judul?: string | null
      gdriveLink?: string | null
      videoFilename?: string
      coverFilename?: string
      slideFilenames?: string[]
    } | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    const db = await getDbOrThrow()
    const photo = (await db.select().from(photos).where(eq(photos.id, id)))[0]
    if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan' }, { status: 404 })

    const hasLibraryFields = LIBRARY_KEYS.some((k) => body[k] !== undefined)

    const updates: Partial<typeof photos.$inferInsert> = {}
    if (body.affiliateLink !== undefined) updates.affiliateLink = body.affiliateLink.trim()
    if (body.productName !== undefined) updates.productName = body.productName.trim()
    if (body.brand !== undefined) updates.brand = body.brand.trim()
    // When library fields are present, picName/comment go through
    // updateLibraryItem instead (it owns their nullable semantics).
    if (!hasLibraryFields) {
      if (body.picName !== undefined) updates.picName = body.picName.trim()
      // Comment is free-form and clearable, so empty string is a valid value here.
      if (body.comment !== undefined) updates.comment = body.comment?.trim() || null
    }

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

    const hasEmpty = Object.values(updates).some((v) => typeof v === 'string' && v.length === 0)
    if (hasEmpty) return NextResponse.json({ error: 'Field tidak boleh kosong' }, { status: 400 })

    // Media rules are checked against the merged FINAL state (create-or-edit
    // semantics), e.g. clearing the judul of a carousel must be rejected.
    if (hasLibraryFields) {
      if (photo.jenis !== 'carousel' && body.slideFilenames !== undefined) {
        return NextResponse.json({ error: 'Hanya carousel yang punya slides' }, { status: 400 })
      }
      const finalJudul = body.judul !== undefined ? body.judul : photo.judul
      let slideTotal: number | undefined
      if (photo.jenis === 'carousel') {
        const currentCount = (await db.select().from(photoSlides).where(eq(photoSlides.photoId, id))).length
        slideTotal = 1 + (body.slideFilenames !== undefined ? body.slideFilenames.length : currentCount)
      }
      const mediaError = validateLibraryMedia({
        jenis: photo.jenis,
        judul: finalJudul,
        hasCover: photo.filename.length > 0,
        slideTotal,
        videoFilename: photo.jenis === 'reel' ? (body.videoFilename !== undefined ? body.videoFilename : photo.videoFilename) : undefined,
      })
      if (mediaError) return NextResponse.json({ error: mediaError }, { status: 400 })
    }

    if (Object.keys(updates).length > 0) {
      await db.update(photos).set(updates).where(eq(photos.id, id))
    }

    // Media sets are replaced wholesale; whatever keys the item no longer
    // references is deleted from storage after the DB write succeeded.
    if (hasLibraryFields) {
      const removedKeys = await updateLibraryItem(db, id, {
        judul: body.judul,
        gdriveLink: body.gdriveLink,
        picName: body.picName,
        comment: body.comment,
        videoFilename: body.videoFilename,
        coverFilename: body.coverFilename,
        slideFilenames: body.slideFilenames,
      })
      for (const key of removedKeys) {
        try {
          await deletePhoto(key)
        } catch (err) {
          console.error(`Orphaned storage object after photo update: ${key}`, err)
        }
      }
    }

    if (Object.keys(updates).length === 0 && !hasLibraryFields) {
      return NextResponse.json({ error: 'Tidak ada field untuk diubah' }, { status: 400 })
    }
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

    // Refused while any Unggahan still references the item — publication
    // history must not dangle.
    const result = await deleteLibraryItem(db, id)
    if (!result.ok) {
      return NextResponse.json(
        { error: `Foto tidak bisa dihapus karena masih dipakai ${result.usedBy} unggahan`, usedBy: result.usedBy },
        { status: 409 },
      )
    }

    // DB first, storage second: a crash in between leaves orphan objects
    // (sweepable) instead of DB rows whose media 404s forever.
    for (const key of result.storageKeys) {
      try {
        await deletePhoto(key)
      } catch (err) {
        console.error(`Orphaned storage object after photo delete: ${key}`, err)
      }
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Delete photo failed:', error)
    return NextResponse.json({ error: 'Failed to delete photo' }, { status: 500 })
  }
}
