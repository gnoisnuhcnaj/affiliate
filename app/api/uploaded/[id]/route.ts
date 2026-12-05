import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { accounts, unggahans } from '@/db/schema'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { resolveActiveMember } from '@/lib/identity'
import {
  allProductsExist,
  cartTicksAreOwnProducts,
  deleteUploaded,
  getUploadedProductIds,
  hasUploadedForPlatform,
  updateUploaded,
  UploadedDuplicateError,
  validateUploaded,
} from '@/lib/api-uploaded'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePagePermission('/uploaded', 'edit')
    if (!auth.ok) return auth.response

    const { id } = await params
    const body = (await request.json().catch(() => null)) as
      | {
          productIds?: string[]
          platform?: string
          socialAccountId?: string
          linkUpload?: string
          uploadedAt?: string
          caption?: string | null
          commentText?: string | null
          music?: string | null
          notes?: string | null
          picMemberId?: string | null
          cartConfirmed?: boolean
          cartProductIds?: string[]
        }
      | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    const db = await getDbOrThrow()
    const row = (await db.select().from(unggahans).where(eq(unggahans.id, id)).limit(1))[0]
    if (!row) return NextResponse.json({ error: 'Unggahan tidak ditemukan' }, { status: 404 })

    const mergedProductIds = body.productIds ?? (await getUploadedProductIds(db, id))
    const mergedError = validateUploaded({
      productIds: mergedProductIds,
      contentId: row.contentId,
      platform: body.platform ?? row.platform,
      socialAccountId: body.socialAccountId ?? row.socialAccountId,
      linkUpload: body.linkUpload ?? row.linkUpload,
      uploadedAt: body.uploadedAt ?? row.uploadedAt,
    })
    if (mergedError) return NextResponse.json({ error: mergedError }, { status: 400 })

    if (body.productIds !== undefined && !(await allProductsExist(db, body.productIds))) {
      return NextResponse.json({ error: 'Ada produk yang tidak ditemukan' }, { status: 400 })
    }

    if (
      body.cartProductIds !== undefined &&
      !cartTicksAreOwnProducts(body.cartProductIds, mergedProductIds)
    ) {
      return NextResponse.json(
        { error: 'Produk keranjang harus termasuk produk yang dipasarkan' },
        { status: 400 },
      )
    }

    if (body.socialAccountId !== undefined && body.socialAccountId !== row.socialAccountId) {
      const account = (
        await db
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.id, body.socialAccountId), isNull(accounts.archivedAt)))
          .limit(1)
      )[0]
      if (!account) return NextResponse.json({ error: 'Akun tidak ditemukan di Registry Akun' }, { status: 400 })
    }

    if (body.picMemberId && !(await resolveActiveMember(db, body.picMemberId))) {
      return NextResponse.json({ error: 'Anggota tim tidak ditemukan atau tidak aktif' }, { status: 400 })
    }

    const nextPlatform = body.platform ?? row.platform
    if (body.platform !== undefined && body.platform !== row.platform) {
      if (await hasUploadedForPlatform(db, row.contentId, nextPlatform, id)) {
        return NextResponse.json(
          { error: 'Content ini sudah punya unggahan di platform tersebut' },
          { status: 400 },
        )
      }
    }

    await updateUploaded(db, id, {
      platform: body.platform,
      socialAccountId: body.socialAccountId,
      linkUpload: body.linkUpload ?? undefined,
      uploadedAt: body.uploadedAt,
      caption: body.caption ?? undefined,
      commentText: body.commentText ?? undefined,
      music: body.music ?? undefined,
      notes: body.notes ?? undefined,
      picMemberId: body.picMemberId !== undefined ? body.picMemberId : undefined,
      productIds: body.productIds,
      cartConfirmed: body.cartConfirmed,
      cartProductIds: body.cartProductIds,
    })
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof UploadedDuplicateError) return NextResponse.json({ error: error.message }, { status: 400 })
    console.error('Update uploaded failed:', error)
    return NextResponse.json({ error: 'Failed to update unggahan' }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePagePermission('/uploaded', 'manage')
    if (!auth.ok) return auth.response

    const db = await getDbOrThrow()
    const { id } = await params
    await deleteUploaded(db, id)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Delete uploaded failed:', error)
    return NextResponse.json({ error: 'Failed to delete unggahan' }, { status: 500 })
  }
}
