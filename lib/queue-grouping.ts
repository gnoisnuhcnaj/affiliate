import type { QueueRowRecord } from './api-auto-schedule'
import { PLATFORM_CHIP_ORDER, type QueueStatus } from './auto-schedule'
import type { PublishedUpload } from './queue-build'

/**
 * Grouping the Antrean Auto Schedule by Content — pure, and pure on purpose.
 *
 * The page shows one card per Content, not one per Content × platform, so a
 * Content owing Threads and Shopee reads as ONE piece of work. Grouping lives
 * here rather than in the browser for two reasons: it has rules worth testing,
 * and rules that only exist client-side cannot be tested at all in this repo
 * (the test run is `node` and `tests/**\/*.test.ts`).
 */

/** A queue row, widened: the client needs everything the row stores. */
export type GroupableRow = QueueRowRecord

export interface GroupableContent {
  id: string
  contentCode: string | null
  /** Cover image key — empty for a reel. */
  filename: string
  /** Video key, set only for a reel. */
  videoFilename: string | null
  /** Carousel slides 2..N in playback order. Empty for a single photo or reel. */
  slideFilenames?: string[]
  /**
   * PIC display name, resolved live from the team roster by the caller.
   *
   * Optional so a caller that has no roster to join against can still group
   * rows — the card renders an em dash for that, which is also what a Content
   * with no PIC recorded shows. The two are deliberately the same rendering:
   * from the card's point of view "unknown" and "nobody" both mean "no name to
   * show", and inventing a second placeholder would imply a difference the
   * reader cannot act on.
   */
  picName?: string | null
  /**
   * Platforms this Content already has an Unggahan for, WITH the Akun and date.
   *
   * The panel needs this to tell the two causes of a missing queue row apart:
   * a platform can be absent because the work is DONE (already published there)
   * or because no Akun matches the source identity (an account has to be
   * registered first). `buildQueue` skips both, so the row list alone cannot
   * distinguish them — and only the second one needs action.
   *
   * Optional for the same reason as `picName`: a caller that does not supply it
   * simply gets the old, undifferentiated rendering.
   */
  publishedUploads?: PublishedUpload[]
}

export interface QueueContentGroup {
  contentId: string
  contentCode: string | null
  /** PIC display name for the Content, or null when none is recorded. */
  picName: string | null
  /** Media key for the card preview — the video for a reel, else the cover. */
  previewFilename: string
  /** Every media key in playback order: cover (or video) first, then slides. */
  mediaFilenames: string[]
  /** Platforms already carrying an Unggahan — see `GroupableContent`. */
  publishedUploads: PublishedUpload[]
  rows: QueueRowRecord[]
}

/**
 * Statuses in the order a person wants to see them.
 *
 * `failed` leads: it is the only status that needs a decision rather than
 * waiting. `completed` trails because it is history, and the list exists to
 * show work.
 *
 * Exported so the client filters against the same order the server sorted by —
 * two lists of "what needs attention" that disagree is worse than either one.
 */
export const STATUS_ORDER: Record<QueueStatus, number> = {
  failed: 0,
  pending: 1,
  progress: 2,
  completed: 3,
}

/**
 * Where a platform sits in the chip row.
 *
 * The order itself lives in `PLATFORM_CHIP_ORDER` (`lib/auto-schedule.ts`) so
 * the card and this sort cannot disagree about which column is which.
 *
 * Unknown platforms sort LAST rather than first: a new platform should not
 * shove the known ones out of their columns.
 */
function platformRank(platform: string): number {
  const index = (PLATFORM_CHIP_ORDER as readonly string[]).indexOf(platform)
  return index === -1 ? PLATFORM_CHIP_ORDER.length : index
}

/**
 * A row that still needs a person.
 *
 * `progress` is excluded: it is already with the engine and offers nothing to
 * act on until it comes back.
 */
export function needsAction(status: QueueStatus): boolean {
  return status === 'pending' || status === 'failed'
}

export function groupQueueByContent(
  contents: GroupableContent[],
  rows: GroupableRow[],
): QueueContentGroup[] {
  const groups = new Map<string, QueueContentGroup>()

  for (const item of contents) {
    groups.set(item.id, {
      contentId: item.id,
      contentCode: item.contentCode,
      picName: item.picName ?? null,
      publishedUploads: item.publishedUploads ?? [],
      // A reel stores its media in the video column and leaves the photo column
      // empty, so a preview that only read `filename` would render every reel
      // as a blank card.
      previewFilename: item.filename || item.videoFilename || '',
      // A reel is one piece of media, so its slides stay out: there is nothing
      // to flip through, and mixing a video with stills would misrepresent it.
      mediaFilenames: item.videoFilename
        ? [item.videoFilename]
        : [item.filename, ...(item.slideFilenames ?? [])].filter((f) => f !== ''),
      rows: [],
    })
  }

  for (const row of rows) {
    groups.get(row.contentId)?.rows.push(row)
  }

  const out: QueueContentGroup[] = []
  for (const group of groups.values()) {
    // A Content with nothing queued is not part of the queue view.
    if (group.rows.length === 0) continue
    // Platform first, status only as a tie-break.
    //
    // A fixed platform column is what makes the list scannable: the eye learns
    // "column 1 is Shopee" once instead of re-reading every card, and status is
    // already carried by the chip's own colour. Sorting by status first made
    // the columns mean something different on each card.
    //
    // The tie-break matters because a Content CAN owe two rows to the same
    // platform (two accounts, or a repost) — those keep needing-action first.
    group.rows.sort(
      (a, b) =>
        platformRank(a.platform) - platformRank(b.platform) ||
        (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9),
    )
    out.push(group)
  }
  return out
}
