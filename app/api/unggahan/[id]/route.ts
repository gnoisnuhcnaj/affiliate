import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { accounts, unggahans } from '@/db/schema'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { resolveActiveMember } from '@/lib/identity'
import {
  allProductsExist,
  cartTicksAreOwnProducts,
  deleteUnggahan,
  getUnggahanProductIds,
  hasUnggahanForPlatform,
  updateUnggahan,
  UnggahanDuplicateError,
  validateUnggahan,
} from '@/lib/api-unggahan'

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
          /**
           * The Komentar Sendiri that actually went out.
           *
           * Forwarded to `updateUnggahan`, which has supported it since it was
           * added, but this route never passed it — so a PATCH carrying a
           * comment silently dropped it (reported 2026-10-01).
           */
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

    // Validate the merged result so a partial patch can't break invariants.
    const mergedProductIds = body.productIds ?? (await getUnggahanProductIds(db, id))
    const mergedError = validateUnggahan({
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

    // Cart ticks may only name products this publication already markets.
    // Checked against the MERGED set, not the stored one: a PATCH that
    // replaces `productIds` and the cart in one go must be judged by the
    // result, or dropping a product while ticking it would slip through and
    // leave a tick pointing at something the post no longer carries.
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
      // Archived registry rows are not publishable (ADR-0009).
      const account = (
        await db
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.id, body.socialAccountId), isNull(accounts.archivedAt)))
          .limit(1)
      )[0]
      if (!account) return NextResponse.json({ error: 'Akun tidak ditemukan di Registry Akun' }, { status: 400 })
    }

    // null clears the PIC; an id must point at an active member.
    if (body.picMemberId && !(await resolveActiveMember(db, body.picMemberId))) {
      return NextResponse.json({ error: 'Anggota tim tidak ditemukan atau tidak aktif' }, { status: 400 })
    }

    // Re-pointing a row at a platform the Content already publishes on would
    // put two Unggahan on one Content × platform pair (2026-09-30) — the
    // exact thing the create route refuses. Checked only when the platform
    // actually CHANGES, so every other edit skips the query, and excluding
    // this row so a no-op save never trips over itself.
    const nextPlatform = body.platform ?? row.platform
    if (body.platform !== undefined && body.platform !== row.platform) {
      if (await hasUnggahanForPlatform(db, row.contentId, nextPlatform, id)) {
        return NextResponse.json(
          { error: 'Content ini sudah punya unggahan di platform tersebut' },
          { status: 400 },
        )
      }
    }

    await updateUnggahan(db, id, {
      platform: body.platform,
      socialAccountId: body.socialAccountId,
      linkUpload: body.linkUpload ?? undefined,
      uploadedAt: body.uploadedAt,
      caption: body.caption ?? undefined,
      // `?? undefined` like the scalar fields, so an ABSENT field leaves the
      // stored comment alone — the partial-update contract the cart relies on.
      // An explicit `null` still clears it.
      commentText: body.commentText ?? undefined,
      music: body.music ?? undefined,
      notes: body.notes ?? undefined,
      picMemberId: body.picMemberId !== undefined ? body.picMemberId : undefined,
      productIds: body.productIds,
      // Passed through undefined-and-all, so a PATCH that never mentions the
      // cart leaves the ticks exactly as they were.
      cartConfirmed: body.cartConfirmed,
      cartProductIds: body.cartProductIds,
    })
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof UnggahanDuplicateError) return NextResponse.json({ error: error.message }, { status: 400 })
    console.error('Update unggahan failed:', error)
    return NextResponse.json({ error: 'Failed to update unggahan' }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePagePermission('/uploaded', 'manage')
    if (!auth.ok) return auth.response

    const db = await getDbOrThrow()
    const { id } = await params
    await deleteUnggahan(db, id)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Delete unggahan failed:', error)
    return NextResponse.json({ error: 'Failed to delete unggahan' }, { status: 500 })
  }
}
