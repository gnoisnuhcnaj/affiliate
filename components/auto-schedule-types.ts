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
  /** Media key for the card preview — the video for a reel, else the cover. */
  previewFilename: string
  /** Every media key in playback order — the right pane shows these as a carousel. */
  mediaFilenames: string[]
  rows: QueueRowView[]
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


