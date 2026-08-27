import { NextResponse } from 'next/server'
import { inArray } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import { JENIS_TYPES, photoProducts, photoSlides, photos, products } from '@/db/schema'
import { contentObjectKey, defaultComment, extensionFor, formatContentCode, productLinkRow, validatePhoto } from '@/lib/photos'
import { listLibraryItems, nextContentCodeNumber, validateLibraryMedia, type LibraryProductRef } from '@/lib/api-library'
import { photoPublicUrl, r2Configured, uploadPhoto } from '@/lib/r2'
import { requireAuth } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const db = await getDbOrThrow()
    const items = await listLibraryItems(db)
    return NextResponse.json({ photos: items })
  } catch (error) {
    console.error('GET photos failed:', error)
    return NextResponse.json({ error: 'Failed to fetch photos' }, { status: 500 })
  }
}

/** Snapshot refs echoed back to clients after a successful registration. */
function productRefRows(rows: Array<typeof photoProducts.$inferSelect>): LibraryProductRef[] {
  return rows.map((r) => ({
    productId: r.productId,
    productName: r.productName,
    brand: r.brand,
    shopeeLink: r.shopeeLink,
    tiktokLink: r.tiktokLink,
    affiliateLink: r.affiliateLink,
  }))
}

/**
 * Parse + validate the ordered featured-product list shared by EVERY jenis
 * (ADR-0008): repeated `productIds` form fields, at least one, no duplicates,
 * each pointing at a registered product. Returns either an error response or
 * the loaded products in request order.
 */
async function resolveFeaturedProducts(
  form: FormData,
  db: Awaited<ReturnType<typeof getDbOrThrow>>,
): Promise<{ error: NextResponse } | { products: Array<typeof products.$inferSelect> }> {
  const productIds = form
    .getAll('productIds')
    .map((v) => String(v).trim())
    .filter((v) => v.length > 0)
  if (productIds.length === 0) {
    return { error: NextResponse.json({ error: 'Konten wajib punya minimal 1 produk' }, { status: 400 }) }
  }
  if (new Set(productIds).size !== productIds.length) {
    return { error: NextResponse.json({ error: 'Produk tidak boleh dipilih dua kali' }, { status: 400 }) }
  }
  const found = await db.select().from(products).where(inArray(products.id, productIds))
  if (found.length !== productIds.length) {
    return { error: NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 404 }) }
  }
  const byId = new Map(found.map((p) => [p.id, p]))
  return { products: productIds.map((id) => byId.get(id)!) }
}

/** Join-table rows for the loaded products, in request order (position 1..N). */
function joinRowsFor(
  loaded: Array<typeof products.$inferSelect>,
  photoId: string,
): Array<typeof photoProducts.$inferInsert> {
  return loaded.map((p, i) => ({ id: nanoid(), photoId, ...productLinkRow(p, i + 1) }))
}

/**
 * Register ONE library item of a rich jenis (carousel/reel). Media files were
 * validated then uploaded to storage before any DB write; the item row plus
 * its slides and featured products are inserted atomically. `contentNumber`
 * is this request's slot in the global ID Content sequence. Returns in the
 * same `{added, errors}` envelope as the single-photo batch below.
 */
async function createMediaItem(
  form: FormData,
  jenis: string,
  db: Awaited<ReturnType<typeof getDbOrThrow>>,
  featured: Array<typeof products.$inferSelect>,
  contentNumber: number,
) {
  const picName = String(form.get('pic') ?? '').trim()

  const filenames: string[] = []
  let videoFilename: string | null = null
  if (jenis === 'reel') {
    videoFilename = String(form.get('videoFilename') ?? '').trim()
  } else {
    const files = form.getAll('photos').filter((f): f is File => f instanceof File)
    if (files.length === 0) return NextResponse.json({ error: 'Carousel wajib punya minimal 1 slide' }, { status: 400 })
    // Validate EVERYTHING before touching storage — one bad file must not
    // leave the earlier slides orphaned in the bucket.
    for (const file of files) {
      const validationError = validatePhoto(file.type, file.size)
      if (validationError) return NextResponse.json({ error: `${file.name}: ${validationError}` }, { status: 400 })
    }
    // One item, all-or-nothing at the DB layer: objects land first, the row
    // + slides are written only after every upload succeeded.
    for (const file of files) {
      const buffer = new Uint8Array(await file.arrayBuffer())
      const filename = contentObjectKey(nanoid(), 'photo', extensionFor(file.type))
      await uploadPhoto(filename, buffer, file.type)
      filenames.push(filename)
    }
  }

  const mediaError = validateLibraryMedia({
    jenis,
    hasCover: filenames.length > 0,
    slideTotal: filenames.length,
    videoFilename,
  })
  if (mediaError) return NextResponse.json({ error: mediaError }, { status: 400 })

  const contentCode = formatContentCode(contentNumber, jenis)
  const id = nanoid()
  const productRows = joinRowsFor(featured, id)
  await db.transaction(async (tx) => {
    await tx.insert(photos).values({
      id,
      filename: filenames[0] ?? '', // reel keeps an empty key; cover is slide 1
      jenis,
      contentCode,
      videoFilename,
      picName,
    })
    if (filenames.length > 1) {
      await tx.insert(photoSlides).values(
        filenames.slice(1).map((filename, i) => ({ id: nanoid(), photoId: id, filename, position: i + 2 })),
      )
    }
    await tx.insert(photoProducts).values(productRows)
  })

  const cover = filenames[0] ?? ''
  const refs = productRefRows(productRows as Array<typeof photoProducts.$inferSelect>)
  return NextResponse.json(
    { added: [{ id, filename: cover, url: cover ? photoPublicUrl(cover) : '', jenis, contentCode, products: refs }], errors: [] },
    { status: 201 },
  )
}

export async function POST(request: Request) {
  try {
    // Auth check for write operation
    const denied = await requireAuth()
    if (denied) return denied

    if (!r2Configured()) {
      return NextResponse.json({ error: 'Object storage belum dikonfigurasi di server (env S3_*: endpoint, access key, secret, bucket, public URL)' }, { status: 503 })
    }
    const form = await request.formData().catch(() => null)
    if (!form) return NextResponse.json({ error: 'Body harus multipart form' }, { status: 400 })

    // Rich media (one item per request) vs the classic single-photo batch.
    const jenis = String(form.get('jenis') ?? '').trim() || 'single_photo'
    if (!(JENIS_TYPES as readonly string[]).includes(jenis)) {
      return NextResponse.json({ error: 'Jenis harus single_photo, carousel, atau reel' }, { status: 400 })
    }

    const db = await getDbOrThrow()
    // Featured products are required for EVERY jenis now (ADR-0008) — the
    // legacy standalone mode (manual per-photo link/name/brand) is gone.
    const featured = await resolveFeaturedProducts(form, db)
    if ('error' in featured) return featured.error

    // ID Content numbers come from the server (race-safe enough at this team
    // size; the UNIQUE index rejects the rare concurrent collision).
    const firstContentNumber = await nextContentCodeNumber(db)

    if (jenis !== 'single_photo') return createMediaItem(form, jenis, db, featured.products, firstContentNumber)

    const files = form.getAll('photos').filter((f): f is File => f instanceof File)
    const pics = form.getAll('pics').map((v) => String(v).trim())
    if (files.length === 0) return NextResponse.json({ error: 'Tidak ada file foto' }, { status: 400 })
    if (pics.length !== files.length || pics.some((v) => v.length === 0)) {
      return NextResponse.json({ error: 'Setiap foto wajib punya nama PIC' }, { status: 400 })
    }

    const added: Array<{ id: string; filename: string; url: string; contentCode: string; picName: string; comment: string | null; products: LibraryProductRef[] }> = []
    const errors: string[] = []
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      const validationError = validatePhoto(file.type, file.size)
      if (validationError) {
        errors.push(`${file.name}: ${validationError}`)
        continue
      }
      const buffer = new Uint8Array(await file.arrayBuffer())
      const filename = contentObjectKey(nanoid(), 'photo', extensionFor(file.type))
      await uploadPhoto(filename, buffer, file.type)
      const id = nanoid()
      const contentCode = formatContentCode(firstContentNumber + i, jenis)
      const productRows = joinRowsFor(featured.products, id)
      // Seed the comment with the catalog links (team completes the text later).
      const comment = defaultComment(productRows)
      await db.insert(photos).values({ id, filename, contentCode, picName: pics[i], comment })
      if (productRows.length > 0) {
        await db.insert(photoProducts).values(productRows)
      }
      added.push({
        id,
        filename,
        url: photoPublicUrl(filename),
        contentCode,
        picName: pics[i],
        comment,
        products: productRefRows(productRows as Array<typeof photoProducts.$inferSelect>),
      })
    }
    return NextResponse.json({ added, errors })
  } catch (error) {
    console.error('POST photos failed:', error)
    return NextResponse.json({ error: 'Failed to upload photos' }, { status: 500 })
  }
}
