import { PLATFORM_CHIP_ORDER } from './auto-schedule'
import type { GroupableContent, GroupableRow } from './queue-grouping'
import type { PublishedUpload } from './queue-build'
import type { GalleryPhoto } from '@/components/gallery-grid'

/**
 * The Workspace's left panel, as a pure function.
 *
 * This is deliberately NOT `groupQueueByContent`. Grouping answers "what work is
 * queued?" and therefore DROPS a Content that owes nothing — correct for the
 * queue view, wrong for the Workspace, where every Content in the library is
 * something the operator can open and work on.
 *
 * The second difference is what a chip says. Grouping only knows about queue
 * rows, so a platform with no row reads as "nothing queued" whether it is
 * already out there or simply has no account. Here the Unggahan is available, so
 * the two can be told apart — the same distinction the right panel already
 * makes, now available to the list.
 *
 * Pure and pure on purpose: the test run is `node` over `tests/**\/*.test.ts`,
 * so rules that only live inside a client component cannot be tested at all in
 * this repo.
 */

/**
 * What one platform chip says about a Content.
 *
 * `no-queue` is the honest wording for "no row and nothing published": a row can
 * be missing because no Akun shares the source identity, or because the account
 * was archived — the data here cannot tell those apart, and claiming a missing
 * ACCOUNT would state something this module does not know.
 */
export type ChipState = 'completed' | 'pending' | 'progress' | 'failed' | 'no-queue'

export interface WorkspacePlatformChip {
  platform: string
  state: ChipState
  /** The queue row behind this chip, when one exists. */
  row: GroupableRow | null
  /** The Unggahan already out on this platform, when one exists. */
  upload: PublishedUpload | null
}

export interface WorkspaceRow {
  contentId: string
  contentCode: string | null
  picName: string | null
  /** The Content's jenis — 'single_photo' | 'carousel' | 'reel'. */
  jenis: string
  /** Media key for the card preview — the video for a reel, else the cover. */
  previewFilename: string
  /** Every media key in playback order: cover (or video) first, then slides. */
  mediaFilenames: string[]
  publishedUploads: PublishedUpload[]
  rows: GroupableRow[]
  chips: WorkspacePlatformChip[]
  /**
   * The PRIMARY product's identity (position 1, ADR-0008). Carried because the
   * centre pane shows it under the photo — the same fields the preview morph's
   * overlay reads, resolved against the registry by the caller.
   */
  primaryProductName: string
  primaryBrand: string
  /**
   * The same shape the gallery card renders from.
   *
   * Carried so the panel row can use the gallery's OWN card component instead
   * of a lookalike: a Content must not appear as a different thing depending on
   * which surface shows it, and a second rendering is exactly how the two drift
   * (the row used to show a bare thumbnail with no overlay).
   */
  photo: GalleryPhotoLike
}

/**
 * The gallery's own card type, reused rather than re-declared.
 *
 * A loosened copy would compile today and drift the moment `GalleryPhoto` gains
 * a field — and the whole point of carrying this is that the panel renders the
 * SAME card component, so the types have to be the same type.
 */
export type GalleryPhotoLike = GalleryPhoto

export interface GroupableContentLike extends GroupableContent {
  /** The Content's jenis — carried so the centre pane can branch on a reel. */
  jenis?: string
  /** PRIMARY product identity (position 1). Empty when the Content has none. */
  primaryProductName?: string
  primaryBrand?: string
  /** How the asset was produced — shown as a badge on the card. */
  creationMethod?: GalleryPhoto['creationMethod']
  /** When it was uploaded — drives the freshness badge. */
  uploadedAt?: string
}

export function buildWorkspaceRows(
  contents: GroupableContentLike[],
  rows: GroupableRow[],
): WorkspaceRow[] {
  const rowsByContent = new Map<string, GroupableRow[]>()
  for (const row of rows) {
    const list = rowsByContent.get(row.contentId) ?? []
    list.push(row)
    rowsByContent.set(row.contentId, list)
  }

  return contents.map((item) => {
    const own = rowsByContent.get(item.id) ?? []
    const uploads = item.publishedUploads ?? []
    return {
      contentId: item.id,
      contentCode: item.contentCode,
      picName: item.picName ?? null,
      jenis: item.jenis ?? (item.videoFilename ? 'reel' : (item.slideFilenames?.length ?? 0) > 0 ? 'carousel' : 'single_photo'),
      primaryProductName: item.primaryProductName ?? '',
      primaryBrand: item.primaryBrand ?? '',
      photo: {
        id: item.id,
        filename: item.filename,
        jenis: item.jenis ?? (item.videoFilename ? 'reel' : (item.slideFilenames?.length ?? 0) > 0 ? 'carousel' : 'single_photo'),
        judul: null,
        contentCode: item.contentCode,
        creationMethod: item.creationMethod ?? null,
        videoFilename: item.videoFilename,
        // The gallery's card counts these for its slide pill, so they have to be
        // the REAL slides — an empty list silently dropped the pill.
        slideFilenames: item.slideFilenames ?? [],
        products: [],
        picName: item.picName ?? '',
        uploadedAt: item.uploadedAt ?? '',
      },
      // A reel stores its media in the video column and leaves the photo column
      // empty, so a preview that only read `filename` would render it blank.
      previewFilename: item.filename || item.videoFilename || '',
      // A reel is one piece of media, so its slides stay out: there is nothing
      // to flip through, and mixing a video with stills would misrepresent it.
      mediaFilenames: item.videoFilename
        ? [item.videoFilename]
        : [item.filename, ...(item.slideFilenames ?? [])].filter((f) => f !== ''),
      publishedUploads: uploads,
      rows: own,
      chips: PLATFORM_CHIP_ORDER.map((platform) => ({
        platform,
        state: resolveChipState(own, uploads, platform),
        row: own.find((r) => r.platform === platform) ?? null,
        upload: uploads.find((u) => u.platform === platform) ?? null,
      })),
    }
  })
}

/**
 * The state of one platform, from the two things that can describe it.
 *
 * The order matters and is the whole rule: a **live queue row wins**, because a
 * Content can be reposted — an Unggahan may exist from an earlier round while a
 * fresh row is still being worked. Reading the Unggahan first would report
 * "done" over work that is actively in flight.
 *
 * With no row, an Unggahan means the work IS done — not that nothing is queued.
 * That is the distinction the queue view cannot make, because `buildQueue` skips
 * an already-published platform and the row list alone goes blank.
 */
function resolveChipState(
  rows: GroupableRow[],
  uploads: PublishedUpload[],
  platform: string,
): ChipState {
  const row = rows.find((r) => r.platform === platform)
  if (row) return row.status
  return uploads.some((u) => u.platform === platform) ? 'completed' : 'no-queue'
}

/**
 * The chip state for one platform of an already-built row.
 *
 * Reads from `chips` rather than re-deriving, so the panel cannot answer
 * differently from the list it was built from. An unknown platform — one absent
 * from `PLATFORM_CHIP_ORDER` — has no chip and is reported as `no-queue`,
 * matching how the grouping sort treats unknown platforms (never first).
 */
export function platformChipState(row: WorkspaceRow, platform: string): ChipState {
  return row.chips.find((c) => c.platform === platform)?.state ?? 'no-queue'
}
