import type { MobileMcpPlatform } from './device-slot-types'

/** Outcome of the most recent job of one kind on one phone, newest attempt only. */
export interface LastPhoneJob {
  deviceId: string
  platform: MobileMcpPlatform
  jobKind: 'content_upload' | 'tiktok_cart' | 'mobile_comment'
  outcome: 'published' | 'cart_attached' | 'comment_posted' | 'failed' | 'uncertain'
  failureCode: string | null
  message: string | null
  at: string
}

export type PhoneJobTone = 'success' | 'destructive' | 'warning' | 'muted'

/** Codes that mean "a button was not where we expected it", as opposed to phone or login trouble. */
const SCREEN_MISMATCH_PATTERN =
  /_not_found$|^caption_|^cart_(?!product_missing)|^comment_(?!outcome)|^(?:create_tap|gallery_open|next_step|media_select)_failed$/

export function needsCalibration(job: LastPhoneJob | undefined): boolean {
  return job?.outcome === 'failed' && SCREEN_MISMATCH_PATTERN.test(job.failureCode ?? '')
}

/** What the last real job proves. Without one there is nothing to claim yet. */
export function describePhoneJob(job: LastPhoneJob | undefined): { label: string; tone: PhoneJobTone } {
  if (!job) return { label: 'Belum dicoba', tone: 'muted' }
  if (job.outcome === 'failed') return { label: 'Terakhir gagal', tone: 'destructive' }
  if (job.outcome === 'uncertain') return { label: 'Perlu dicek', tone: 'warning' }
  return { label: 'Terakhir berhasil', tone: 'success' }
}
