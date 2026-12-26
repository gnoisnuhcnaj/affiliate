import { NextResponse } from 'next/server'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { createHash } from 'node:crypto'
import { mediaRegistrationOperations, stagedMediaUploads } from '@/db/schema'
import { stagedObjectKey } from '@/lib/media-object-key'
import { reserveMediaRegistration, promoteMediaRegistration, registrationSnapshot } from '@/lib/media-registration'
import { requireOwnedStagedMedia } from '@/lib/staged-media'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import { accounts, autoSchedulePublications, contentProducts, contentSlides, contents, products, teamMembers } from '@/db/schema'
import {
  deriveJenis,
  extensionFor,
  productLinkRow,
  validatePhoto,
  parseCreationMethod,
  type CreationMethod,
  type MediaKind,
} from '@/lib/photos'
import { assignContentTags, parseTagIds, validateContentTags } from '@/lib/api-tags'
import { assignCreator, validateCreatorAssignment } from '@/lib/api-creators'
import {
  listLibraryItems,
  readMediaQueue,
  validateLibraryMedia,
  type LibraryProductRef,
} from '@/lib/api-library'
import { createUnggahan } from '@/lib/api-unggahan'
import { buildQueueForContent } from '@/lib/api-auto-schedule'
import { accountIdentityKey, normalizeUsername } from '@/lib/auto-schedule'
import { getOrCreatePublication } from '@/lib/publication-draft'
import { validateTiktokPublication } from '@/lib/queue-build'
import { businessDateToday } from '@/lib/day-window'
import { photoPublicUrl, r2Configured, uploadPhoto } from '@/lib/r2'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'

/**
 * PIC form-field convention (shared with the products API): `pic` holds a
 * team-member ID. The member's name is snapshotted into picName so legacy
 * consumers and the fallback display keep working without a join. One item per
 * request means one PIC — the old parallel `pics` array is gone.
 */
async function picValueFor(
  id: string,
  db: Awaited<ReturnType<typeof getDbOrThrow>>,
): Promise<{ picMemberId: string | null; picName: string }> {
  const member = (await db.select().from(teamMembers).where(eq(teamMembers.id, id)).limit(1))[0]
  if (!member) throw new Error('__invalid_pic')
  return { picMemberId: member.id, picName: member.name }
}

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const auth = await requirePagePermission('/content', 'view')
    if (!auth.ok) return auth.response
    const db = await getDbOrThrow()
    const items = await listLibraryItems(db)
    return NextResponse.json({ contents: items })
  } catch (error) {
    console.error('GET photos failed:', error)
    return NextResponse.json({ error: 'Failed to fetch photos' }, { status: 500 })
  }
}

/** Snapshot refs echoed back to clients after a successful registration. */
function productRefRows(rows: Array<typeof contentProducts.$inferSelect>): LibraryProductRef[] {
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
  contentId: string,
): Array<typeof contentProducts.$inferInsert> {
  return loaded.map((p, i) => ({ id: nanoid(), contentId, ...productLinkRow(p, i + 1) }))
}

/**
 * Register ONE library item. Media is validated then uploaded to storage
 * before any DB write; the item row plus its slides and featured products are
 * inserted atomically. `contentNumber` is this request's slot in the global
 * ID Content sequence.
 *
 * Slot 1 of the queue is the COVER for single_photo/carousel; for a reel the
 * single video goes to `videoFilename` instead and `filename` stays empty.
 */
async function createMediaItem(
  media: Array<{ kind: MediaKind; file?: File; key?: string }>,
  jenis: string,
  db: Awaited<ReturnType<typeof getDbOrThrow>>,
  featured: Array<typeof products.$inferSelect>,
  registration: { operationId: string; ownerId: string; fingerprint: string },
  /**
   * Metadata resolved from the request before any upload happens. Bundled into
   * one object rather than a sixth positional argument — the signature was
   * already at the edge of readable.
   */
  meta: {
    pic: { picMemberId: string | null; picName: string }
    /** Validated at the request boundary; every new asset declares one. */
    creationMethod: CreationMethod
    creatorId: string
    /**
     * Free-form labels, normalised at the request boundary (2026-10-07).
     * Optional: an asset may be registered untagged, and `[]` is the value
     * that says so.
     */
    tags: string[]
    /**
     * The TikTok publication, when the request carried one. Null since
     * 2026-09-25: a Content may be created before it is posted anywhere, and
     * the panel records the source publication afterwards.
     */
    tiktok: { accountId: string; link: string } | null
    accountUsername: string | null
    caption: string | null
    secondCaption: string | null
  },
) {
  const fingerprints: string[] = []
  for (const item of media) fingerprints.push(item.file ? createHash('sha256').update(new Uint8Array(await item.file.arrayBuffer())).digest('hex') : item.key ?? '')
  const fingerprint = createHash('sha256').update(JSON.stringify([registration.fingerprint, fingerprints, meta, featured.map((p) => p.id)])).digest('hex')
  const [existing] = await db.select().from(mediaRegistrationOperations).where(eq(mediaRegistrationOperations.id, registration.operationId))
  if (existing) {
    const snapshot = registrationSnapshot(existing.snapshot)
    if (existing.ownerId !== registration.ownerId || snapshot.fingerprint !== fingerprint) return NextResponse.json({ error: 'Operasi registrasi tidak cocok' }, { status: 409 })
    if (existing.status === 'completed') {
      const [saved] = await db.select().from(contents).where(eq(contents.id, existing.contentId))
      const refs = await db.select().from(contentProducts).where(eq(contentProducts.contentId, existing.contentId))
      return NextResponse.json({ added: saved ? [{ ...saved, products: productRefRows(refs), url: saved.filename ? photoPublicUrl(saved.filename) : '' }] : [], errors: [] }, { status: 200 })
    }
    if (existing.status === 'promoting') return NextResponse.json({ error: 'Registrasi sedang berjalan; periksa kembali tanpa membuat operasi baru' }, { status: 409 })
  }
  const plannedSources = media.map((item, index) => item.kind === 'video' ? item.key ?? '' : stagedObjectKey(registration.operationId, `media-${index + 1}`, extensionFor(item.file?.type ?? '')))
  const reservationBeforeUpload = await reserveMediaRegistration(db, registration.operationId, registration.ownerId, jenis, fingerprint, existing ? registrationSnapshot(existing.snapshot).media.map((item) => item.sourceKey) : plannedSources)
  if (!existing && !reservationBeforeUpload.fresh) return NextResponse.json({ error: 'Registrasi yang sama sedang berjalan; coba periksa kembali' }, { status: 409 })
  if (reservationBeforeUpload.fresh) {
    const claimed = await db.update(mediaRegistrationOperations).set({ status: 'staging' }).where(and(eq(mediaRegistrationOperations.id, registration.operationId), eq(mediaRegistrationOperations.status, 'reserved'))).returning()
    if (claimed.length !== 1) return NextResponse.json({ error: 'Upload sedang berjalan' }, { status: 409 })
  } else if (reservationBeforeUpload.operation.status === 'staging') return NextResponse.json({ error: 'Upload awal belum terkonfirmasi; periksa operasi sebelum mengulangi' }, { status: 409 })
  const filenames: string[] = []
  let videoFilename: string | null = null

  for (const item of existing ? [] : media) {
    if (item.kind !== 'video' || !item.key) continue
    const staged = await requireOwnedStagedMedia(db, item.key, registration.ownerId)
    if (staged.status !== 'ready') return NextResponse.json({ error: 'Upload video belum siap' }, { status: 409 })
  }
  if (existing) {
    const sources = registrationSnapshot(existing.snapshot).media.map((item) => item.sourceKey)
    if (jenis === 'reel') videoFilename = sources[0]
    else filenames.push(...sources)
  } else if (jenis === 'reel') {
    videoFilename = media[0].key ?? null
  } else {
    // Validate EVERYTHING before touching storage — one bad file must not
    // leave the earlier slides orphaned in the bucket.
    for (const item of media) {
      if (item.kind !== 'photo' || !item.file) continue
      const validationError = validatePhoto(item.file.type, item.file.size)
      if (validationError) {
        return NextResponse.json({ error: `${item.file.name}: ${validationError}` }, { status: 400 })
      }
    }
    // One item, all-or-nothing at the DB layer: objects land first, the row
    // + slides are written only after every upload succeeded.
    for (const [index, item] of media.entries()) {
      if (item.kind === 'video') {
        filenames.push(item.key ?? '')
        continue
      }
      const file = item.file
      if (!file) continue
      const buffer = new Uint8Array(await file.arrayBuffer())
      const filename = plannedSources[index]
      await db.insert(stagedMediaUploads).values({ key: filename, ownerId: registration.ownerId, status: 'uploading', metadata: { mime: file.type, size: file.size, kind: 'photo' } })
      await uploadPhoto(filename, buffer, file.type)
      await db.update(stagedMediaUploads).set({ status: 'ready' }).where(eq(stagedMediaUploads.key, filename))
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

  const sourceKeys = jenis === 'reel' ? [videoFilename!] : filenames
  const reserved = reservationBeforeUpload
  if (reserved.fresh) await db.transaction(async (tx) => {
    for (const key of sourceKeys) {
      const rows = await tx.update(stagedMediaUploads).set({ operationId: registration.operationId }).where(and(eq(stagedMediaUploads.key, key), eq(stagedMediaUploads.ownerId, registration.ownerId), eq(stagedMediaUploads.status, 'ready'), isNull(stagedMediaUploads.operationId))).returning()
      if (rows.length !== 1 || rows[0].operationId !== registration.operationId) throw new Error('Media staging tidak tersedia')
    }
    await tx.update(mediaRegistrationOperations).set({ status: 'reserved' }).where(and(eq(mediaRegistrationOperations.id, registration.operationId), eq(mediaRegistrationOperations.status, 'staging')))
  })
  await promoteMediaRegistration(db, registration.operationId, registration.ownerId)
  const targets = reserved.snapshot.media.map((item) => item.targetKey)
  if (jenis === 'reel') videoFilename = targets[0]
  else filenames.splice(0, filenames.length, ...targets)
  const contentCode = reserved.operation.contentCode
  const id = reserved.operation.contentId
  const productRows = joinRowsFor(featured, id)
  await db.transaction(async (tx) => {
    await tx.insert(contents).values({
      id,
      filename: filenames[0] ?? '', // reel keeps an empty key; cover is slot 1
      jenis,
      contentCode,
      videoFilename,
      picName: meta.pic.picName,
      picMemberId: meta.pic.picMemberId,
      creationMethod: meta.creationMethod,
      tags: [],
      ...(meta.accountUsername ? { accountUsername: meta.accountUsername } : {}),
    })
    await assignCreator(tx as typeof db, id, meta.creatorId)
    await assignContentTags(tx as typeof db, id, meta.tags)
    if (filenames.length > 1) {
      await tx.insert(contentSlides).values(
        filenames.slice(1).map((filename, i) => ({ id: nanoid(), contentId: id, filename, position: i + 2 })),
      )
    }
    await tx.insert(contentProducts).values(productRows)
    await tx.update(mediaRegistrationOperations).set({ status: 'completed', updatedAt: new Date().toISOString() }).where(eq(mediaRegistrationOperations.id, registration.operationId))
    await tx.update(stagedMediaUploads).set({ status: 'consumed', updatedAt: new Date().toISOString() }).where(eq(stagedMediaUploads.operationId, registration.operationId))
    // The TikTok Unggahan, in the SAME transaction as the Content when the
    // request carried one. Products come from the Content's own featured list;
    // TikTok's one-brand rule lives in the picker UI, as it does everywhere
    // else (CONTEXT.md).
    if (meta.tiktok) {
      await createUnggahan(tx, {
        contentId: id,
        platform: 'tiktok',
        socialAccountId: meta.tiktok.accountId,
        linkUpload: meta.tiktok.link,
        uploadedAt: businessDateToday(),
        productIds: featured.map((p) => p.id),
      })
    }
  })

  // After the transaction, not inside it: the queue build reads what was just
  // committed, and running it inside would make its reads race the same writes.
  // A Content created WITH a TikTok publication is born eligible (ADR-0022), so
  // its rows must exist the moment it does, with no button to press (ADR-0023).
  // One created WITHOUT builds nothing yet: `buildCandidatesForContent` requires
  // the source publication, and the backfill endpoint rebuilds once it is
  // recorded — so the queue is never left stale-but-present.
  if (meta.accountUsername || meta.caption || meta.secondCaption) {
    const draft = await getOrCreatePublication(db, id)
    const fallbackCaption = featured.map((p) => p.name).join(', ')
    const targetCaption = (meta.caption ?? '').trim() || (draft.caption.trim() || fallbackCaption)
    if (draft.lockedAt === null && ((targetCaption && targetCaption !== draft.caption) || meta.secondCaption)) {
      await db
        .update(autoSchedulePublications)
        .set({ caption: targetCaption, ...(meta.secondCaption ? { commentText: meta.secondCaption } : {}), updatedAt: new Date().toISOString() })
        .where(eq(autoSchedulePublications.id, draft.id))
    }
  }
  await buildQueueForContent(db, id)

  const cover = filenames[0] ?? ''
  const refs = productRefRows(productRows as Array<typeof contentProducts.$inferSelect>)
  return NextResponse.json(
    { added: [{ id, filename: cover, url: cover ? photoPublicUrl(cover) : '', jenis, contentCode, creationMethod: meta.creationMethod, products: refs }], errors: [] },
    { status: 201 },
  )
}

export async function POST(request: Request) {
  try {
    // Auth check for write operation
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

    if (!r2Configured()) {
      return NextResponse.json({ error: 'Object storage belum dikonfigurasi di server (env S3_*: endpoint, access key, secret, bucket, public URL)' }, { status: 503 })
    }
    const form = await request.formData().catch(() => null)
    if (!form) return NextResponse.json({ error: 'Body harus multipart form' }, { status: 400 })

    // The media the client queued, in queue order. The jenis is DERIVED from
    // it — a declared `jenis` is only accepted when it agrees with what
    // arrived, so the row can never contradict its own media.
    const media = readMediaQueue({
      kinds: String(form.get('mediaKinds') ?? '').split(','),
      photoFiles: form.getAll('contents').filter((f): f is File => f instanceof File),
      videoKeys: form.getAll('videoKeys').map((v) => String(v)),
    })
    if (media === null) {
      return NextResponse.json({ error: 'Daftar media tidak valid' }, { status: 400 })
    }
    const derived = deriveJenis(media)
    if (derived === null) {
      return NextResponse.json({ error: 'Unggah minimal 1 foto atau 1 video' }, { status: 400 })
    }
    const declared = String(form.get('jenis') ?? '').trim()
    if (declared.length > 0 && declared !== derived) {
      return NextResponse.json(
        { error: `Jenis tidak sesuai media: seharusnya ${derived}` },
        { status: 400 },
      )
    }
    const jenis = derived

    const db = await getDbOrThrow()
    // Featured products are required for EVERY jenis (ADR-0008) — the legacy
    // standalone mode (manual per-photo link/name/brand) is gone.
    const featured = await resolveFeaturedProducts(form, db)
    if ('error' in featured) return featured.error

    // PIC is one member for the whole item (one item per request).
    const picRaw = String(form.get('pic') ?? '').trim()
    if (!picRaw) return NextResponse.json({ error: 'PIC wajib dipilih' }, { status: 400 })
    const pic = await picValueFor(picRaw, db).catch(() => null)
    if (!pic) {
      return NextResponse.json({ error: 'PIC tidak ditemukan di anggota team' }, { status: 400 })
    }

    // Metode creation is REQUIRED here even though the column is nullable:
    // every NEW asset must declare how it was produced. Legacy rows stay NULL
    // on purpose (their method is unknowable), so the requirement lives at this
    // boundary rather than as a NOT NULL constraint.
    const creationMethod = parseCreationMethod(form.get('creationMethod'))
    if (creationMethod === null) {
      return NextResponse.json({ error: 'Metode creation wajib dipilih' }, { status: 400 })
    }

    // Free-form labels, OPTIONAL (2026-10-07). Sent as a JSON string because
    // every multipart field is a string; `normalizeTags` accepts that shape and
    // also tolerates junk, since a malformed tag list is not worth failing a
    // Content write over.
    let creatorId: string
    try { creatorId = await validateCreatorAssignment(db, form.get('creatorId')) }
    catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Creator wajib dipilih' }, { status: 400 }) }
    if (form.has('tags')) return NextResponse.json({ error: 'Pilih Tag terdaftar melalui tagIds; Tag bebas tidak diterima' }, { status: 400 })
    let tags: string[]
    try { tags = parseTagIds(form.get('tagIds') ?? []); await validateContentTags(db, tags) }
    catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Tag tidak valid' }, { status: 400 }) }

    // The TikTok publication, OPTIONAL since 2026-09-25. It used to be two
    // required fields, which asked an operator to report a post before they had
    // made one; the panel's TikTok row is now where it is recorded.
    //
    // Validated rather than trusted when present: half a pair is not a
    // publication, and accepting `accountId` with no `link` (or the reverse)
    // would create an Unggahan whose platform and history disagree. Both
    // together, or neither.
    const tiktokAccountId = String(form.get('tiktokAccountId') ?? '').trim()
    const tiktokLink = String(form.get('tiktokLink') ?? '').trim()
    const tiktokProvided = tiktokAccountId !== '' || tiktokLink !== ''
    if (tiktokProvided) {
      const tiktokError = validateTiktokPublication({ accountId: tiktokAccountId, link: tiktokLink })
      if (tiktokError) return NextResponse.json({ error: tiktokError }, { status: 400 })
    }

    const rawAccountUsername = String(form.get('accountUsername') ?? '').trim()
    let accountUsername: string | null = null
    if (rawAccountUsername) {
      const normalized = normalizeUsername(rawAccountUsername)
      if (!normalized) return NextResponse.json({ error: 'Akun Konten tidak valid' }, { status: 400 })
      const activeAccounts = await db.select({ username: accounts.username, groupName: accounts.groupName }).from(accounts).where(isNull(accounts.archivedAt))
      if (!activeAccounts.some((acc) => accountIdentityKey(acc) === normalized)) {
        return NextResponse.json({ error: 'Akun Konten tidak ditemukan atau sudah diarsipkan' }, { status: 400 })
      }
      accountUsername = normalized
    }
    const rawCaption = String(form.get('caption') ?? '').trim()
    if (rawCaption.length > 10_000) {
      return NextResponse.json({ error: 'Caption terlalu panjang (maksimal 10.000 karakter)' }, { status: 400 })
    }
    const caption = rawCaption || null
    const secondCaption = String(form.get('secondCaption') ?? '').trim() || null
    if (secondCaption && secondCaption.length > 10_000) {
      return NextResponse.json({ error: 'Caption kedua terlalu panjang (maksimal 10.000 karakter)' }, { status: 400 })
    }

    // ID Content numbers come from the server (race-safe enough at this team
    // size; the UNIQUE index rejects the rare concurrent collision).
    const requestedOperation = String(form.get('operationId') ?? '').trim()
    const operationId = requestedOperation || nanoid()
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(operationId)) return NextResponse.json({ error: 'Identitas registrasi tidak valid' }, { status: 400 })
    return await createMediaItem(media, jenis, db, featured.products, { operationId, ownerId: auth.member.id, fingerprint: jenis }, {
      pic,
      creationMethod,
      creatorId,
      tags,
      tiktok: tiktokProvided ? { accountId: tiktokAccountId, link: tiktokLink } : null,
      accountUsername,
      caption,
      secondCaption,
    })
  } catch (error) {
    console.error('POST photos failed:', error)
    return NextResponse.json({ error: 'Failed to upload photos' }, { status: 500 })
  }
}
