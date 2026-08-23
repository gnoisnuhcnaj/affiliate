import { NextResponse } from 'next/server'
import { desc, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import { photos, products } from '@/db/schema'
import { defaultComment, extensionFor, productLinkSnapshot, validatePhoto } from '@/lib/photos'
import { photoPublicUrl, r2Configured, uploadPhoto } from '@/lib/r2'
import { requireAuth } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const db = await getDbOrThrow()
    const all = await db.select().from(photos).orderBy(desc(photos.uploadedAt))
    return NextResponse.json({ photos: all })
  } catch (error) {
    console.error('GET photos failed:', error)
    return NextResponse.json({ error: 'Failed to fetch photos' }, { status: 500 })
  }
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
    const files = form.getAll('photos').filter((f): f is File => f instanceof File)
    const pics = form.getAll('pics').map((v) => String(v).trim())
    if (files.length === 0) return NextResponse.json({ error: 'Tidak ada file foto' }, { status: 400 })
    if (pics.length !== files.length || pics.some((v) => v.length === 0)) {
      return NextResponse.json({ error: 'Setiap foto wajib punya nama PIC' }, { status: 400 })
    }

    // Linked mode: one registered product for all files of this session — links,
    // product name and brand are copied from the product as snapshots.
    const productId = String(form.get('productId') ?? '').trim() || null
    const db = await getDbOrThrow()
    let product: (typeof products.$inferSelect) | null = null
    if (productId) {
      product = (await db.select().from(products).where(eq(products.id, productId)))[0]
      if (!product) return NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 404 })
    }

    // Legacy mode: per-photo link, name and brand come with the request.
    const links = form.getAll('links').map((v) => String(v).trim())
    const productNames = form.getAll('productNames').map((v) => String(v).trim())
    const brands = form.getAll('brands').map((v) => String(v).trim())
    if (!product) {
      if (links.length !== files.length || links.some((l) => l.length === 0)) {
        return NextResponse.json({ error: 'Setiap foto wajib punya affiliate link' }, { status: 400 })
      }
      if (productNames.length !== files.length || productNames.some((v) => v.length === 0)) {
        return NextResponse.json({ error: 'Setiap foto wajib punya nama produk' }, { status: 400 })
      }
      if (brands.length !== files.length || brands.some((v) => v.length === 0)) {
        return NextResponse.json({ error: 'Setiap foto wajib punya brand' }, { status: 400 })
      }
    }

    const added: Array<{ id: string; filename: string; url: string; affiliateLink: string; productName: string; brand: string; picName: string; productId: string | null; comment: string | null }> = []
    const errors: string[] = []
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      const validationError = validatePhoto(file.type, file.size)
      if (validationError) {
        errors.push(`${file.name}: ${validationError}`)
        continue
      }
      // Resolve once per photo: product snapshot, or the per-photo legacy fields.
      const resolved = product
        ? productLinkSnapshot(product)
        : { productId: null, shopeeLink: null, tiktokLink: null, affiliateLink: links[i], productName: productNames[i], brand: brands[i] }
      // Seed the comment with the effective links (team completes the text later).
      const comment = defaultComment(resolved)

      const buffer = new Uint8Array(await file.arrayBuffer())
      const filename = `${nanoid()}.${extensionFor(file.type)}`
      await uploadPhoto(filename, buffer, file.type)
      const id = nanoid()
      await db.insert(photos).values({ id, filename, picName: pics[i], comment, ...resolved })
      added.push({ id, filename, url: photoPublicUrl(filename), picName: pics[i], comment, ...resolved })
    }
    return NextResponse.json({ added, errors })
  } catch (error) {
    console.error('POST photos failed:', error)
    return NextResponse.json({ error: 'Failed to upload photos' }, { status: 500 })
  }
}
