import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { accounts, unggahans } from '@/db/schema'
import { requireRole } from '@/lib/api-auth-middleware'
import { resolveActiveMember } from '@/lib/identity'
import {
  allProductsExist,
  deleteUnggahan,
  getUnggahanProductIds,
  updateUnggahan,
  validateUnggahan,
} from '@/lib/api-unggahan'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireRole('editor')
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
          music?: string | null
          notes?: string | null
          picMemberId?: string | null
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

    await updateUnggahan(db, id, {
      platform: body.platform,
      socialAccountId: body.socialAccountId,
      linkUpload: body.linkUpload ?? undefined,
      uploadedAt: body.uploadedAt,
      caption: body.caption ?? undefined,
      music: body.music ?? undefined,
      notes: body.notes ?? undefined,
      picMemberId: body.picMemberId !== undefined ? body.picMemberId : undefined,
      productIds: body.productIds,
    })
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Update unggahan failed:', error)
    return NextResponse.json({ error: 'Failed to update unggahan' }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireRole('editor')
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
