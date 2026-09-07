import type { QueueRowRecord } from './api-auto-schedule'
import type { QueueStatus } from './auto-schedule'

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
}

export interface QueueContentGroup {
  contentId: string
  contentCode: string | null
  /** Media key for the card preview — the video for a reel, else the cover. */
  previewFilename: string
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
      // A reel stores its media in the video column and leaves the photo column
      // empty, so a preview that only read `filename` would render every reel
      // as a blank card.
      previewFilename: item.filename || item.videoFilename || '',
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
    group.rows.sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9))
    out.push(group)
  }
  return out
}
