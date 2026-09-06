import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { accounts, contents } from '@/db/schema'
import { requireAuth, requireRole } from '@/lib/api-auth-middleware'
import { resolveActiveMember } from '@/lib/identity'
import { allProductsExist, createUnggahan, listUnggahans, validateUnggahan } from '@/lib/api-unggahan'
import { buildQueueForContent } from '@/lib/api-auto-schedule'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const denied = await requireAuth()
    if (denied) return denied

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
    const auth = await requireRole('editor')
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
        }
      | null

    // Shape/URL checks are pure; library item & account existence is DB-backed.
    const validationError = validateUnggahan(body ?? {})
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    const db = await getDbOrThrow()
    if (!(await allProductsExist(db, body!.productIds!))) {
      return NextResponse.json({ error: 'Ada produk yang tidak ditemukan' }, { status: 400 })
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
    })
    // The queue builds itself here rather than on a button (ADR-0023): this is
    // the write that can make a Content eligible — or settle a platform it
    // owed — so waiting for a manual rebuild would leave the queue lying.
    await buildQueueForContent(db, body!.contentId!)
    return NextResponse.json({ id }, { status: 201 })
  } catch (error) {
    console.error('POST unggahan failed:', error)
    return NextResponse.json({ error: 'Failed to create unggahan' }, { status: 500 })
  }
}
