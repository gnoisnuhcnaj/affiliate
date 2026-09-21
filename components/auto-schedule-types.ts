import type { QueueStatus } from '@/lib/auto-schedule'

/**
 * Shapes shared by the Auto Schedule panes.
 *
 * Mirrors `lib/queue-grouping.ts`, which builds the payload on the server; the
 * grouping rules are tested there, so this file only names what arrives.
 */

export interface QueueRowView {
  id: string
  contentId: string
  platform: string
  accountId: string
  caption: string
  productIds: string[]
  scheduledFor: string
  status: QueueStatus
  publishedUrl: string | null
  failureReason: string | null
  externalPostId: string | null
  unggahanId: string | null
}

export interface QueueContentGroupView {
  contentId: string
  contentCode: string | null
  /**
   * PIC display name for the Content, or null when none is recorded.
   *
   * Resolved server-side from the team roster (lib/pic.ts), so the name follows
   * a rename without the client holding a roster of its own.
   */
  picName: string | null
  /** Media key for the card preview — the video for a reel, else the cover. */
  previewFilename: string
  /** Every media key in playback order — the right pane shows these as a carousel. */
  mediaFilenames: string[]
  /**
   * Platforms this Content is already out on, with the Akun and date.
   *
   * The panel reads this to tell WHY a platform has no queue row: already
   * published (nothing to do) versus no Akun matching the source identity (an
   * account still has to be registered). Only the second needs action, and
   * without this both render identically.
   */
  publishedUploads: PublishedUploadView[]
  rows: QueueRowView[]
}

/**
 * One platform a Content is already out on.
 *
 * Carries the identity and the date, not just the platform name, so a finished
 * platform reads exactly like a finished queue row — "posted, by this account,
 * on this day". A bare name left those rows blank while the TikTok row above
 * them named its account, which read as work that had vanished rather than
 * completed.
 */
export interface PublishedUploadView {
  platform: string
  accountUsername: string | null
  accountArchived: boolean
  /** ISO date, day precision — an Unggahan records the day, not a time. */
  uploadedAt: string
  linkUpload: string
}

export interface BacklogEntry {
  contentId: string
  contentCode: string | null
}

/**
 * A Content's TikTok publication — its SOURCE.
 *
 * Auto Schedule copies FROM TikTok, so this publication never becomes a queue
 * row. The right pane reads it only to show TikTok's single step with the date
 * the Content actually went out there.
 */
export interface SourceUpload {
  linkUpload: string
  /** ISO date, day precision — an Unggahan records the day, not a time. */
  uploadedAt: string
  /**
   * The Akun this Content went out from on TikTok — the SOURCE identity every
   * target platform is matched against.
   *
   * Null only when no account resolves at all; the panel then shows the date
   * alone rather than claiming an identity it cannot name.
   */
  accountUsername: string | null
  /**
   * That Akun is archived — retired, not gone.
   *
   * It still HAS a name, and the name is still shown: "Arsip Akun" hides an
   * account from the default registry view, it does not erase it (CONTEXT.md).
   * What changes is that nothing may be posted through it any more, so the row
   * reports `Archived` and its Post button is disabled.
   */
  accountArchived: boolean
}

/**
 * What a save attempt actually did.
 *
 * Three cases, because the editor answers them differently: `saved` is the only
 * one that may claim "Tersimpan"; `failed` leaves the draft dirty for another
 * try; `conflict` means someone else saved first, so the draft is kept and the
 * operator is asked, in a standing notice, whether to overwrite.
 */
export type SaveOutcome = 'saved' | 'failed' | 'conflict'

export const STATUS_LABELS: Record<QueueStatus, string> = {
  pending: 'Menunggu',
  progress: 'Dikirim',
  completed: 'Tayang',
  failed: 'Gagal',
}

export const STATUS_VARIANTS: Record<QueueStatus, 'secondary' | 'outline' | 'default' | 'destructive'> = {
  pending: 'secondary',
  progress: 'outline',
  completed: 'default',
  failed: 'destructive',
}


