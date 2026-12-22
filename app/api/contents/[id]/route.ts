import { NextResponse } from 'next/server'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import { contentProducts, contentSlides, contents, products, teamMembers } from '@/db/schema'
import { parseCreationMethod, productLinkRow } from '@/lib/photos'
import { assignContentTags, parseTagIds, validateContentTags } from '@/lib/api-tags'
import { assignCreator, validateCreatorAssignment } from '@/lib/api-creators'
import { deleteLibraryItem, updateLibraryItem, validateLibraryMedia } from '@/lib/api-library'
import { deletePhoto } from '@/lib/r2'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { promoteEditedContentMedia } from '@/lib/content-media-edit'

export const dynamic = 'force-dynamic'

/** Fields owned by the library media model — routed through updateLibraryItem. */
const LIBRARY_KEYS = ['judul', 'picMemberId', 'videoFilename', 'coverFilename', 'slideFilenames', 'accountUsername'] as const

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Auth check
    const auth = await requirePagePermission('/content', 'edit')
    if (!auth.ok) return auth.response
    const fetchSite = request.headers.get('sec-fetch-site')
    if (
      (request.headers.has('origin') ||
        request.headers.has('cookie') ||
        (fetchSite !== null && fetchSite !== 'same-origin')) &&
      !sameOriginMutation(request)
    ) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }

    const { id } = await params
    const body = (await request.json().catch(() => null)) as {
      productIds?: string[]
      productName?: string
      brand?: string
      picMemberId?: string | null
      judul?: string | null
      videoFilename?: string
      coverFilename?: string
      slideFilenames?: string[]
      /** One of CREATION_METHODS. Omit to leave it untouched; never send '' to clear. */
      creationMethod?: string
      /**
       * Free-form labels (2026-10-07). Replaces the whole list when sent;
       * omit to leave it untouched. Normalised server-side, so `[]` is the way
       * to clear every tag.
       */
      tags?: string[]
      tagIds?: unknown
      creatorId?: unknown
      /**
       * The handle this Content posts as on every platform (2026-09-26).
       * Normalized server-side; a blank clears it.
       */
      accountUsername?: string | null
    } | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    const db = await getDbOrThrow()
    const photo = (await db.select().from(contents).where(eq(contents.id, id)))[0]
    if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan' }, { status: 404 })

    const hasLibraryFields = LIBRARY_KEYS.some((k) => body[k] !== undefined)
    if ((body.coverFilename !== undefined && typeof body.coverFilename !== 'string') || (body.videoFilename !== undefined && typeof body.videoFilename !== 'string') || (body.slideFilenames !== undefined && (!Array.isArray(body.slideFilenames) || body.slideFilenames.some((key) => typeof key !== 'string')))) return NextResponse.json({ error: 'Daftar media tidak valid' }, { status: 400 })

    const updates: Partial<typeof contents.$inferInsert> = {}
    // PIC goes through updateLibraryItem (it owns the name-snapshot sync).
    let picUpdate: { picMemberId: string | null } | undefined
    if (body.picMemberId !== undefined) {
      const memberId = body.picMemberId?.trim() || null
      if (memberId) {
        const member = (await db.select().from(teamMembers).where(eq(teamMembers.id, memberId)).limit(1))[0]
        if (!member) return NextResponse.json({ error: 'PIC tidak ditemukan di anggota team' }, { status: 400 })
      }
      picUpdate = { picMemberId: memberId }
    }

    // Metode creation: sent → must be one of CREATION_METHODS. An explicitly
    // EMPTY string is rejected rather than treated as "clear it" — the value is
    // replaced, never blanked, so the operator can always see and correct it
    // instead of the row falling back to "Belum diisi".
    if (body.creationMethod !== undefined) {
      if (typeof body.creationMethod === 'string' && body.creationMethod.trim() === '') {
        return NextResponse.json({ error: 'Metode creation tidak boleh dikosongkan' }, { status: 400 })
      }
      const parsed = parseCreationMethod(body.creationMethod)
      if (parsed === null) {
        return NextResponse.json({ error: 'Metode creation tidak dikenali' }, { status: 400 })
      }
      updates.creationMethod = parsed
    }

    // Tags: the list is REPLACED wholesale when sent, the same contract
    // `productIds` follows — the picker holds the full set, so a diff would
    // only give the server a chance to disagree with what is on screen.
    // Normalised here rather than trusted: the picker trims and dedupes, but
    // this route is also reachable by script.
    if (body.tags !== undefined) return NextResponse.json({ error: 'Pilih Tag terdaftar melalui tagIds; Tag bebas tidak diterima' }, { status: 400 })
    let creatorId: string | undefined
    if (body.creatorId !== undefined) {
      try { creatorId = await validateCreatorAssignment(db, body.creatorId, id) }
      catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Creator tidak valid' }, { status: 400 }) }
    }
    let tagIds: string[] | undefined
    if (body.tagIds !== undefined) {
      try { tagIds = parseTagIds(body.tagIds); await validateContentTags(db, tagIds, id) }
      catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Tag tidak valid' }, { status: 400 }) }
    }

    // Featured products are replaced wholesale (ADR-0008): every listed id is
    // re-snapshotted at positions 1..N; rows for dropped products disappear.
    let replacementRows: Array<typeof contentProducts.$inferInsert> | null = null
    if (body.productIds !== undefined) {
      if (body.productName !== undefined || body.brand !== undefined) {
        return NextResponse.json(
          { error: 'Ganti produk dan ubah teks nama/brand tidak boleh sekaligus' },
          { status: 400 },
        )
      }
      const productIds = body.productIds.map((v) => String(v).trim()).filter((v) => v.length > 0)
      if (productIds.length === 0) {
        return NextResponse.json({ error: 'Konten wajib punya minimal 1 produk' }, { status: 400 })
      }
      if (new Set(productIds).size !== productIds.length) {
        return NextResponse.json({ error: 'Produk tidak boleh dipilih dua kali' }, { status: 400 })
      }
      const found = await db.select().from(products).where(inArray(products.id, productIds))
      if (found.length !== productIds.length) {
        return NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 404 })
      }
      const byId = new Map(found.map((p) => [p.id, p]))
      replacementRows = productIds.map((pid, i) => ({ id: nanoid(), contentId: id, ...productLinkRow(byId.get(pid)!, i + 1) }))
    }

    // Primary-row label edits ("seperti + New Product"): rename the snapshot
    // text of the position-1 row without touching the registry product — the
    // registry keeps its own name and any later re-snapshot resets this text.
    let primaryText: { productName?: string; brand?: string } | null = null
    if (body.productName !== undefined || body.brand !== undefined) {
      const productName = body.productName?.trim()
      const brand = body.brand?.trim()
      if (!productName || !brand) {
        return NextResponse.json({ error: 'Nama produk dan brand tidak boleh kosong' }, { status: 400 })
      }
      primaryText = { productName, brand }
    }

    const hasEmpty = Object.values(updates).some((v) => typeof v === 'string' && v.length === 0)
    if (hasEmpty) return NextResponse.json({ error: 'Field tidak boleh kosong' }, { status: 400 })

    // Media rules are checked against the merged FINAL state (create-or-edit
    // semantics) — e.g. a carousel must never drop its last slide.
    if (hasLibraryFields) {
      if (photo.jenis !== 'carousel' && body.slideFilenames !== undefined) {
        return NextResponse.json({ error: 'Hanya carousel yang punya slides' }, { status: 400 })
      }
      let slideTotal: number | undefined
      if (photo.jenis === 'carousel') {
        const currentCount = (await db.select().from(contentSlides).where(eq(contentSlides.contentId, id))).length
        slideTotal = 1 + (body.slideFilenames !== undefined ? body.slideFilenames.length : currentCount)
      }
      const mediaError = validateLibraryMedia({
        jenis: photo.jenis,
        hasCover: photo.filename.length > 0,
        slideTotal,
        videoFilename: photo.jenis === 'reel' ? (body.videoFilename !== undefined ? body.videoFilename : photo.videoFilename) : undefined,
      })
      if (mediaError) return NextResponse.json({ error: mediaError }, { status: 400 })
    }

    if (body.coverFilename !== undefined || body.videoFilename !== undefined || body.slideFilenames !== undefined) {
      const slides = await db.select().from(contentSlides).where(eq(contentSlides.contentId, id))
      const attached = new Set([photo.filename, photo.videoFilename ?? '', ...slides.map((slide) => slide.filename)].filter(Boolean))
      const proposed = [body.coverFilename ?? photo.filename, ...(body.slideFilenames ?? slides.map((slide) => slide.filename)), body.videoFilename ?? photo.videoFilename ?? ''].filter(Boolean)
      if (!photo.contentCode && proposed.some((key) => !attached.has(key))) return NextResponse.json({ error: 'Content legacy tanpa kode perlu diperiksa sebelum mengganti media' }, { status: 409 })
      try {
        const replacements = await promoteEditedContentMedia(db, photo.contentCode ?? '', auth.member.id, attached, proposed)
        if (body.coverFilename) body.coverFilename = replacements.get(body.coverFilename) ?? body.coverFilename
        if (body.videoFilename) body.videoFilename = replacements.get(body.videoFilename) ?? body.videoFilename
        if (body.slideFilenames) body.slideFilenames = body.slideFilenames.map((key) => replacements.get(key) ?? key)
      } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Media belum dapat diganti' }, { status: 409 }) }
    }


    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`content-edit:${id}`}))`)
      const [current] = await tx.select().from(contents).where(eq(contents.id, id))
      if (!current || JSON.stringify(current) !== JSON.stringify(photo)) throw new Error('Content sudah berubah; muat ulang sebelum menyimpan')
      if (primaryText) {
        const [primary] = await tx.select().from(contentProducts).where(and(eq(contentProducts.contentId, id), eq(contentProducts.position, 1)))
        if (!primary) throw new Error('Konten belum terhubung ke produk terdaftar')
        await tx.update(contentProducts).set(primaryText).where(eq(contentProducts.id, primary.id))
      }
      if (creatorId !== undefined) await assignCreator(tx as typeof db, id, creatorId)
      if (tagIds !== undefined) await assignContentTags(tx as typeof db, id, tagIds)
      if (Object.keys(updates).length > 0) await tx.update(contents).set(updates).where(eq(contents.id, id))
      if (replacementRows) {
        await tx.delete(contentProducts).where(eq(contentProducts.contentId, id))
        await tx.insert(contentProducts).values(replacementRows)
      }
      if (hasLibraryFields) await updateLibraryItem(tx as typeof db, id, {
        judul: body.judul,
        ...(picUpdate !== undefined ? { picMemberId: picUpdate.picMemberId } : {}),
        videoFilename: body.videoFilename,
        coverFilename: body.coverFilename,
        slideFilenames: body.slideFilenames,
        ...(body.accountUsername !== undefined ? { accountUsername: body.accountUsername } : {}),
      })
      // Retain dropped objects until reference-aware cleanup can prove them unused.
      // A failed or ambiguous edit must never authorize deleting an attached object.
    })

    if (Object.keys(updates).length === 0 && tagIds === undefined && creatorId === undefined && !hasLibraryFields && !replacementRows && !primaryText) {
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
    if (!sameOriginMutation(request)) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }
    // Removing content also removes its stored media and task references.
    const auth = await requirePagePermission('/content', 'manage')
    if (!auth.ok) return auth.response

    const { id } = await params
    const db = await getDbOrThrow()
    const photo = (await db.select().from(contents).where(eq(contents.id, id)))[0]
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
