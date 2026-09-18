import { asc, desc, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts, contentProducts, contentSlides, contents, unggahans } from '@/db/schema'
import { memberNameMap, picDisplayName } from './pic'
import type { PublishedUpload } from './queue-build'
import { parseCreationMethod, type CreationMethod } from './photos'

/**
 * Reading the WHOLE library for the Workspace list.
 *
 * Separate from `listContentsByIds` in `lib/queue-build.ts`, and the difference
 * is the point: that one takes ids because the queue only ever needs the
 * Contents that HAVE rows. The Workspace shows every Content, so narrowing by
 * id is exactly the filter it must not apply — a Content with nothing queued is
 * still something the operator can open and work on.
 *
 * It lives in its own module rather than beside its sibling because that file
 * carries a change from another piece of work; adding here keeps the two
 * independent.
 *
 * Ordering is newest-first, matching the gallery. The Workspace list is what
 * replaces the gallery's own list, so the two must not disagree about what
 * "first" means.
 */
export async function listAllLibraryContents(db: DbConnection): Promise<
  Array<{
    id: string
    contentCode: string | null
    filename: string
    videoFilename: string | null
    jenis: string
    creationMethod: CreationMethod | null
    uploadedAt: string
    slideFilenames: string[]
    picName: string | null
    publishedUploads: PublishedUpload[]
    primaryProductName: string
    primaryBrand: string
  }>
> {
  const [rows, slides, memberNames, published, productRows] = await Promise.all([
    db
      .select({
        id: contents.id,
        contentCode: contents.contentCode,
        filename: contents.filename,
        videoFilename: contents.videoFilename,
        jenis: contents.jenis,
        creationMethod: contents.creationMethod,
        uploadedAt: contents.uploadedAt,
        picMemberId: contents.picMemberId,
        picName: contents.picName,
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
    // The PRIMARY product per Content (position 1, ADR-0008) — what the centre
    // pane shows under the photo.
    db
      .select({
        contentId: contentProducts.contentId,
        position: contentProducts.position,
        productName: contentProducts.productName,
        brand: contentProducts.brand,
      })
      .from(contentProducts)
      .orderBy(asc(contentProducts.position)),
  ])

  const primaryByContent = new Map<string, { productName: string; brand: string }>()
  for (const p of productRows) {
    // Ordered by position, so the first row seen for a Content is its primary.
    if (!primaryByContent.has(p.contentId)) {
      primaryByContent.set(p.contentId, { productName: p.productName, brand: p.brand })
    }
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

  return rows.map((r) => ({
    id: r.id,
    contentCode: r.contentCode,
    filename: r.filename,
    videoFilename: r.videoFilename,
    jenis: r.jenis,
    // The column is free text; the card's badge only understands the three
    // known methods, so anything else reads as "Belum diisi" rather than
    // reaching a lookup that would render nothing.
    creationMethod: parseCreationMethod(r.creationMethod),
    uploadedAt: r.uploadedAt,
    slideFilenames: slidesByContent.get(r.id) ?? [],
    publishedUploads: uploadsByContent.get(r.id) ?? [],
    primaryProductName: primaryByContent.get(r.id)?.productName ?? '',
    primaryBrand: primaryByContent.get(r.id)?.brand ?? '',
    // Null rather than '' when nobody is recorded: the card renders an em dash
    // for that, and an empty string would be indistinguishable from a member
    // whose name is genuinely blank.
    picName: picDisplayName(r.picMemberId, r.picName, memberNames),
  }))
}
