import { NextResponse } from 'next/server'
import { and, desc, eq, ilike } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import { products } from '@/db/schema'
import { extensionFor, validatePhoto } from '@/lib/photos'
import { photoPublicUrl, r2Configured, uploadPhoto } from '@/lib/r2'
import { requireAuth } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const db = await getDbOrThrow()
    const all = await db.select().from(products).orderBy(desc(products.createdAt))
    return NextResponse.json({ products: all })
  } catch (error) {
    console.error('GET products failed:', error)
    return NextResponse.json({ error: 'Failed to fetch products' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    // Auth check for write operation
    const isAuthenticated = await requireAuth(request)
    if (!isAuthenticated) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    if (!r2Configured()) {
      return NextResponse.json(
        { error: 'Object storage belum dikonfigurasi di server (env S3_*: endpoint, access key, secret, bucket, public URL)' },
        { status: 503 },
      )
    }
    const form = await request.formData().catch(() => null)
    if (!form) return NextResponse.json({ error: 'Body harus multipart form' }, { status: 400 })

    const file = form.get('photo')
    if (!(file instanceof File)) return NextResponse.json({ error: 'Foto produk wajib diunggah' }, { status: 400 })

    const brand = String(form.get('brand') ?? '').trim()
    const name = String(form.get('name') ?? '').trim()
    const shopeeLink = String(form.get('shopeeLink') ?? '').trim()
    const picName = String(form.get('picName') ?? '').trim()
    const tiktokLink = String(form.get('tiktokLink') ?? '').trim()

    if (!brand) return NextResponse.json({ error: 'Nama brand wajib diisi' }, { status: 400 })
    if (!name) return NextResponse.json({ error: 'Nama produk wajib diisi' }, { status: 400 })
    if (!shopeeLink) return NextResponse.json({ error: 'Link affiliate Shopee wajib diisi' }, { status: 400 })
    if (!picName) return NextResponse.json({ error: 'PIC wajib diisi' }, { status: 400 })

    const validationError = validatePhoto(file.type, file.size)
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    const db = await getDbOrThrow()
    const duplicate = (
      await db.select().from(products).where(and(ilike(products.brand, brand), ilike(products.name, name))).limit(1)
    )[0]
    if (duplicate) {
      return NextResponse.json({ error: 'Produk dengan brand dan nama yang sama sudah terdaftar' }, { status: 409 })
    }

    const buffer = new Uint8Array(await file.arrayBuffer())
    const filename = `${nanoid()}.${extensionFor(file.type)}`
    await uploadPhoto(filename, buffer, file.type)

    const id = nanoid()
    await db.insert(products).values({
      id,
      brand,
      name,
      photoFilename: filename,
      shopeeLink,
      tiktokLink: tiktokLink || null,
      picName,
    })
    const row = (await db.select().from(products).where(eq(products.id, id)))[0]
    return NextResponse.json({ product: { ...row, url: photoPublicUrl(filename) } }, { status: 201 })
  } catch (error) {
    console.error('POST products failed:', error)
    return NextResponse.json({ error: 'Failed to create product' }, { status: 500 })
  }
}
