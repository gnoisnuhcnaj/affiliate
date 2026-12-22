import { asc, desc, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts, contentProducts, contentSlides, contents, unggahans } from '@/db/schema'
import { memberNameMap, picDisplayName } from './pic'
import type { PublishedUpload } from './queue-build'
import { parseCreationMethod, type CreationMethod } from './photos'
import { listContentTagDetails } from './api-tags'
import { listCreators } from './api-creators'
import type { LibraryItemView, LibraryProductRef } from './api-library'

/**
 * One featured product of a Content, as the Edit tab's table needs it.
 *
 * `id` is the PRODUCT id (null once the product was deleted — the FK is
 * `set null`), which is what `PATCH productIds` replaces wholesale. The name and
 * brand ride along so a deleted product still shows what it was.
 */
export interface WorkspaceProductRef {
  id: string
  productName: string
  brand: string
  shopeeLink: string
  tiktokLink: string | null
}

export interface WorkspaceLibraryContent {
  id: string
  contentCode: string | null
  filename: string
  videoFilename: string | null
  jenis: string
  creationMethod: CreationMethod | null
  creatorId: string | null
  creatorName: string | null
  uploadedAt: string
  slideFilenames: string[]
  picName: string | null
  /** The handle this Content posts as on every platform (2026-09-26). */
  accountUsername: string | null
  publishedUploads: PublishedUpload[]
  primaryProductName: string
  primaryBrand: string
  /**
   * EVERY featured product, in position order — not just the primary.
   *
   * The Edit tab replaces the whole list through `PATCH productIds`
   * (ADR-0008), so it needs the full set to seed its table. Sending only the
   * primary left the table empty, which read as "no products chosen" and
   * made the picker look broken.
   */
  products: WorkspaceProductRef[]
  tags: string[]
  tagIds: string[]
  tagDetails: import('./tag-registry').RegisteredTag[]
}

async function loadRawLibraryBundle(db: DbConnection) {
  const [tagDetails, creatorsList, rows, slides, memberNames, published, productRows] = await Promise.all([
    listContentTagDetails(db),
    listCreators(db),
    db
      .select({
        id: contents.id,
        contentCode: contents.contentCode,
        judul: contents.judul,
        filename: contents.filename,
        videoFilename: contents.videoFilename,
        jenis: contents.jenis,
        creationMethod: contents.creationMethod,
        creatorId: contents.creatorId,
        uploadedAt: contents.uploadedAt,
        picMemberId: contents.picMemberId,
        picName: contents.picName,
        // The handle this Content posts as on every platform (2026-09-26).
        accountUsername: contents.accountUsername,
        // Free-form labels (2026-10-07) — the Edit tab's tag picker seeds from
        // these, and the row list does not read them.
        tags: contents.tags,
      })
      .from(contents)
      .orderBy(desc(contents.uploadedAt)),
    // One query for every slide, rather than one per Content.
    db.select().from(contentSlides).orderBy(asc(contentSlides.position)),
    memberNameMap(db),
    // Joined to the Akun so a finished platform can name the identity that
    // posted it — an archived one included, since the row must still say WHO,
    // not just THAT.
    db
      .select({
        contentId: unggahans.contentId,
        platform: unggahans.platform,
        uploadedAt: unggahans.uploadedAt,
        linkUpload: unggahans.linkUpload,
        accountUsername: accounts.username,
        accountArchivedAt: accounts.archivedAt,
      })
      .from(unggahans)
      .leftJoin(accounts, eq(accounts.id, unggahans.socialAccountId)),
    // EVERY featured product per Content (position 1 = primary, ADR-0008) —
    // what the centre pane shows AND what the Edit tab's table seeds from.
    db
      .select({
        contentId: contentProducts.contentId,
        position: contentProducts.position,
        productId: contentProducts.productId,
        productName: contentProducts.productName,
        brand: contentProducts.brand,
        shopeeLink: contentProducts.shopeeLink,
        tiktokLink: contentProducts.tiktokLink,
        affiliateLink: contentProducts.affiliateLink,
      })
      .from(contentProducts)
      .orderBy(asc(contentProducts.position)),
  ])

  const creatorNames = new Map(creatorsList.map((creator) => [creator.id, creator.name]))

  const primaryByContent = new Map<string, { productName: string; brand: string }>()
  const workspaceProductsByContent = new Map<string, WorkspaceProductRef[]>()
  const libraryProductsByContent = new Map<string, LibraryProductRef[]>()
  for (const p of productRows) {
    // Ordered by position, so the first row seen for a Content is its primary.
    if (!primaryByContent.has(p.contentId)) {
      primaryByContent.set(p.contentId, { productName: p.productName, brand: p.brand })
    }
    const workspaceList = workspaceProductsByContent.get(p.contentId) ?? []
    workspaceList.push({
      // A deleted product leaves `productId` null; the empty string is what the
      // table's row key and the picker treat as "no longer in the registry".
      id: p.productId ?? '',
      productName: p.productName,
      brand: p.brand,
      shopeeLink: p.shopeeLink,
      tiktokLink: p.tiktokLink,
    })
    workspaceProductsByContent.set(p.contentId, workspaceList)

    const libraryList = libraryProductsByContent.get(p.contentId) ?? []
    libraryList.push({
      productId: p.productId,
      productName: p.productName,
      brand: p.brand,
      shopeeLink: p.shopeeLink,
      tiktokLink: p.tiktokLink,
      affiliateLink: p.affiliateLink,
    })
    libraryProductsByContent.set(p.contentId, libraryList)
  }

  const slidesByContent = new Map<string, string[]>()
  for (const slide of slides) {
    const list = slidesByContent.get(slide.contentId) ?? []
    list.push(slide.filename)
    slidesByContent.set(slide.contentId, list)
  }

  const uploadsByContent = new Map<string, PublishedUpload[]>()
  for (const u of published) {
    const list = uploadsByContent.get(u.contentId) ?? []
    list.push({
      platform: u.platform,
      accountUsername: u.accountUsername ?? null,
      accountArchived: u.accountArchivedAt !== null,
      uploadedAt: u.uploadedAt,
      linkUpload: u.linkUpload,
    })
    uploadsByContent.set(u.contentId, list)
  }

  return {
    tagDetails,
    creatorNames,
    rows,
    memberNames,
    primaryByContent,
    workspaceProductsByContent,
    libraryProductsByContent,
    slidesByContent,
    uploadsByContent,
  }
}

function buildWorkspaceContents(bundle: Awaited<ReturnType<typeof loadRawLibraryBundle>>): WorkspaceLibraryContent[] {
  const {
    tagDetails,
    creatorNames,
    rows,
    memberNames,
    primaryByContent,
    workspaceProductsByContent,
    slidesByContent,
    uploadsByContent,
  } = bundle

  return rows.map((r) => {
    const contentTags = tagDetails.get(r.id) ?? []
    return {
      id: r.id,
      contentCode: r.contentCode,
      filename: r.filename,
      videoFilename: r.videoFilename,
      jenis: r.jenis,
      // The column is free text; the card's badge only understands the three
      // known methods, so anything else reads as "Belum diisi" rather than
      // reaching a lookup that would render nothing.
      creationMethod: parseCreationMethod(r.creationMethod),
      creatorId: r.creatorId,
      creatorName: r.creatorId ? creatorNames.get(r.creatorId) ?? null : null,
      uploadedAt: r.uploadedAt,
      slideFilenames: slidesByContent.get(r.id) ?? [],
      publishedUploads: uploadsByContent.get(r.id) ?? [],
      primaryProductName: primaryByContent.get(r.id)?.productName ?? '',
      primaryBrand: primaryByContent.get(r.id)?.brand ?? '',
      products: workspaceProductsByContent.get(r.id) ?? [],
      // Null rather than '' when nobody is recorded: the card renders an em dash
      // for that, and an empty string would be indistinguishable from a member
      // whose name is genuinely blank.
      picName: picDisplayName(r.picMemberId, r.picName, memberNames),
      accountUsername: r.accountUsername ?? null,
      tags: contentTags.map((tag) => tag.name),
      tagIds: contentTags.map((tag) => tag.id),
      tagDetails: contentTags,
    }
  })
}

function buildLibraryItems(bundle: Awaited<ReturnType<typeof loadRawLibraryBundle>>): LibraryItemView[] {
  const {
    tagDetails,
    creatorNames,
    rows,
    memberNames,
    libraryProductsByContent,
    slidesByContent,
  } = bundle

  return rows.map((r) => {
    const contentTags = tagDetails.get(r.id) ?? []
    return {
      id: r.id,
      filename: r.filename,
      jenis: r.jenis,
      judul: r.judul,
      contentCode: r.contentCode,
      videoFilename: r.videoFilename,
      picName: picDisplayName(r.picMemberId, r.picName, memberNames) ?? '',
      picMemberId: r.picMemberId,
      creationMethod: parseCreationMethod(r.creationMethod),
      creatorId: r.creatorId,
      creatorName: r.creatorId ? creatorNames.get(r.creatorId) ?? null : null,
      tags: contentTags.map((tag) => tag.name),
      tagIds: contentTags.map((tag) => tag.id),
      tagDetails: contentTags,
      uploadedAt: r.uploadedAt,
      products: libraryProductsByContent.get(r.id) ?? [],
      slideFilenames: slidesByContent.get(r.id) ?? [],
    }
  })
}

/**
 * Load both the gallery `LibraryItemView[]` and Workspace `WorkspaceLibraryContent[]`
 * from a SINGLE concurrent DB scan so `/content` SSR never scans the 6 library tables twice.
 */
export async function listWorkspaceLibraryAndItems(db: DbConnection): Promise<{
  workspaceContents: WorkspaceLibraryContent[]
  libraryItems: LibraryItemView[]
}> {
  const bundle = await loadRawLibraryBundle(db)
  return {
    workspaceContents: buildWorkspaceContents(bundle),
    libraryItems: buildLibraryItems(bundle),
  }
}

/**
 * Reading the WHOLE library for the Workspace list.
 *
 * The whole library, unfiltered, and that is the point: the queue's own reader
 * took ids because it only ever needed the Contents that HAVE rows. The
 * Workspace shows every Content, so narrowing by id is exactly the filter it
 * must not apply — a Content with nothing queued is still something the
 * operator can open and work on.
 *
 * Ordering is newest-first, matching the gallery. The Workspace list is what
 * replaces the gallery's own list, so the two must not disagree about what
 * "first" means.
 */
export async function listAllLibraryContents(db: DbConnection): Promise<WorkspaceLibraryContent[]> {
  const bundle = await loadRawLibraryBundle(db)
  return buildWorkspaceContents(bundle)
}
