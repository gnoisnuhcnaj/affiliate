import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { accounts, contents } from '@/db/schema'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { resolveActiveMember } from '@/lib/identity'
import {
  allProductsExist,
  cartTicksAreOwnProducts,
  createUploaded,
  listUploaded,
  UploadedDuplicateError,
  validateUploaded,
} from '@/lib/api-uploaded'
import { buildQueueForContent } from '@/lib/api-auto-schedule'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const gate = await requirePagePermission('/uploaded', 'view')
    if (!gate.ok) return gate.response

    const db = await getDbOrThrow()
    const items = await listUploaded(db)
    return NextResponse.json({ uploaded: items, unggahan: items })
  } catch (error) {
    console.error('GET uploaded failed:', error)
    return NextResponse.json({ error: 'Failed to fetch unggahan' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requirePagePermission('/uploaded', 'edit')
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => null)) as
      | {
          productIds?: string[]
          contentId?: string
          platform?: string
          socialAccountId?: string
          linkUpload?: string
          uploadedAt?: string
          caption?: string
          music?: string
          notes?: string
          picMemberId?: string | null
          cartConfirmed?: boolean
          cartProductIds?: string[]
        }
      | null

    const validationError = validateUploaded(body ?? {})
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    const db = await getDbOrThrow()
    if (!(await allProductsExist(db, body!.productIds!))) {
      return NextResponse.json({ error: 'Ada produk yang tidak ditemukan' }, { status: 400 })
    }
    if (
      body!.cartProductIds !== undefined &&
      !cartTicksAreOwnProducts(body!.cartProductIds, body!.productIds!)
    ) {
      return NextResponse.json(
        { error: 'Produk keranjang harus termasuk produk yang dipasarkan' },
        { status: 400 },
      )
    }
    if (body!.picMemberId && !(await resolveActiveMember(db, body!.picMemberId))) {
      return NextResponse.json({ error: 'Anggota tim tidak ditemukan atau tidak aktif' }, { status: 400 })
    }
    const item = (await db.select({ id: contents.id }).from(contents).where(eq(contents.id, body!.contentId!)).limit(1))[0]
    if (!item) return NextResponse.json({ error: 'Content tidak ditemukan' }, { status: 400 })

    const account = (
      await db
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.id, body!.socialAccountId!), isNull(accounts.archivedAt)))
        .limit(1)
    )[0]
    if (!account) return NextResponse.json({ error: 'Akun tidak ditemukan di Registry Akun' }, { status: 400 })

    const id = await createUploaded(db, {
      contentId: body!.contentId!,
      platform: body!.platform!,
      socialAccountId: body!.socialAccountId!,
      linkUpload: body?.linkUpload,
      uploadedAt: body?.uploadedAt,
      caption: body?.caption,
      music: body?.music,
      notes: body?.notes,
      picMemberId: body?.picMemberId ?? null,
      productIds: body!.productIds!,
      ...(typeof body?.cartConfirmed === 'boolean' ? { cartConfirmed: body.cartConfirmed } : {}),
      ...(body?.cartProductIds !== undefined ? { cartProductIds: body.cartProductIds } : {}),
    })
    await buildQueueForContent(db, body!.contentId!)
    return NextResponse.json({ id }, { status: 201 })
  } catch (error) {
    if (error instanceof UploadedDuplicateError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    console.error('POST uploaded failed:', error)
    return NextResponse.json({ error: 'Failed to create unggahan' }, { status: 500 })
  }
}
