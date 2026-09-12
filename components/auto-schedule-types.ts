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


