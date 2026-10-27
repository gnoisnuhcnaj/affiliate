import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { accounts, contents } from '@/db/schema'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { resolveActiveMember } from '@/lib/identity'
import {
  allProductsExist,
  cartTicksAreOwnProducts,
  createUnggahan,
  listUnggahans,
  UnggahanDuplicateError,
  validateUnggahan,
} from '@/lib/api-unggahan'
import { buildQueueForContent } from '@/lib/api-auto-schedule'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const gate = await requirePagePermission('/uploaded', 'view')
    if (!gate.ok) return gate.response

    const db = await getDbOrThrow()
    const items = await listUnggahans(db)
    return NextResponse.json({ unggahan: items })
  } catch (error) {
    console.error('GET unggahan failed:', error)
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

    // Shape/URL checks are pure; library item & account existence is DB-backed.
    const validationError = validateUnggahan(body ?? {})
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    const db = await getDbOrThrow()
    if (!(await allProductsExist(db, body!.productIds!))) {
      return NextResponse.json({ error: 'Ada produk yang tidak ditemukan' }, { status: 400 })
    }
    // Same rule as the PATCH guard: a cart may only name products the post
    // markets. On create the marketed set IS the submitted one, so this is
    // the whole check.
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
    // The duplicate check (one Content × one platform = one Unggahan,
    // 2026-09-30) lives INSIDE `createUnggahan` and is mapped to a 400 by the
    // catch below — it has five callers and a rule kept per-caller is a rule
    // that is one refactor away from being enforced in four places out of
    // five.
    const account = (
      await db
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.id, body!.socialAccountId!), isNull(accounts.archivedAt)))
        .limit(1)
    )[0]
    if (!account) return NextResponse.json({ error: 'Akun tidak ditemukan di Registry Akun' }, { status: 400 })

    const id = await createUnggahan(db, {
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
      // The cart, on the CREATE path as well as the edit. Without it a
      // publication recorded here could never carry an attestation at all,
      // however carefully staff filled one in. Both fields, so the column
      // rows already rely on stays reachable from this path too.
      ...(typeof body?.cartConfirmed === 'boolean' ? { cartConfirmed: body.cartConfirmed } : {}),
      ...(body?.cartProductIds !== undefined ? { cartProductIds: body.cartProductIds } : {}),
    })
    // The queue builds itself here rather than on a button (ADR-0023): this is
    // the write that can make a Content eligible — or settle a platform it
    // owed — so waiting for a manual rebuild would leave the queue lying.
    await buildQueueForContent(db, body!.contentId!)
    return NextResponse.json({ id }, { status: 201 })
  } catch (error) {
    // A refused duplicate is the caller's own input, not a server failure —
    // 400 with the reason, so the form can show it instead of "gagal".
    if (error instanceof UnggahanDuplicateError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    console.error('POST unggahan failed:', error)
    return NextResponse.json({ error: 'Failed to create unggahan' }, { status: 500 })
  }
}
