import { z } from 'zod'

export const DEVICE_UPLOAD_BASE_DIR = '/sdcard/DCIM/LivouUpload'
/** Used while practising without an account, and by an agent that explores by hand. */
export const PRACTICE_ALBUM = 'KontenUji'
/** Steps write this instead of a name, because the album is called after the account that posts. */
export const ALBUM_TOKEN = '{album}'
/** Flows taught before 2026-12-30 still ask for the album by the one name it had then. */
const FORMER_ALBUM_TARGET = 'exact:Livou'

/**
 * Galleries name an album after its folder, so this one holds nothing but the files of one job. The
 * name is what a person sees in the app, and it keeps two accounts on one phone apart.
 */
export function deviceAlbumName(username: string | undefined): string {
  // A leading dot would hide the folder from every gallery.
  return (username ?? '').replace(/[^A-Za-z0-9._-]/g, '').replace(/^[._-]+/, '').slice(0, 60) || PRACTICE_ALBUM
}

/** The target of a step with the real album name filled in. */
export function resolveAlbumTarget(pattern: string, album: string): string {
  return pattern === FORMER_ALBUM_TARGET ? `exact:${album}` : pattern.replaceAll(ALBUM_TOKEN, album)
}

export const MAX_MEDIA_ITEM_BYTES = 250 * 1024 * 1024
export const MAX_MEDIA_ITEMS_PER_JOB = 35

const JOB_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/
const ALLOWED_MEDIA_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'webm', 'mov'] as const
export type AllowedMediaExtension = (typeof ALLOWED_MEDIA_EXTENSIONS)[number]

const DEVICE_FILE_NAME_PATTERN = /^[0-9]{2}_item\.(jpg|jpeg|png|webp|mp4|webm|mov)$/

/**
 * Validate a job folder name so it is safe on both Windows filesystems and Android shell paths.
 * One in 64 generated IDs starts with "-". That is fine here: the name only ever ends an absolute
 * path, so no command can read it as an option.
 */
export function safeJobFolderSegment(jobId: string): string {
  if (!JOB_ID_PATTERN.test(jobId)) {
    throw new Error('Invalid mobile upload job id')
  }
  return jobId
}

/** Remote Android gallery directory for a single upload job. */
export function deviceUploadDirectory(jobId: string): string {
  return `${DEVICE_UPLOAD_BASE_DIR}/${safeJobFolderSegment(jobId)}`
}

/** Extract and validate a media extension from a storage object key. */
export function extractAllowedMediaExtension(objectKey: string): AllowedMediaExtension {
  const dot = objectKey.lastIndexOf('.')
  if (dot <= 0 || dot === objectKey.length - 1) {
    throw new Error('Unsupported media extension')
  }
  const ext = objectKey.slice(dot + 1).toLowerCase()
  if (!(ALLOWED_MEDIA_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new Error('Unsupported media extension')
  }
  return ext as AllowedMediaExtension
}

/** Build a deterministic, ASCII-only filename preserving carousel slide order (`01_item.jpg`, `02_item.mp4`). */
export function buildDeviceMediaFileName(index: number, objectKey: string): string {
  if (!Number.isSafeInteger(index) || index < 0 || index >= MAX_MEDIA_ITEMS_PER_JOB) {
    throw new Error('Invalid media item index')
  }
  const ext = extractAllowedMediaExtension(objectKey)
  return `${String(index + 1).padStart(2, '0')}_item.${ext}`
}

/** The album folder of one job. Removing the job folder takes it along. */
export function deviceAlbumDirectory(jobId: string, username?: string): string {
  return `${deviceUploadDirectory(jobId)}/${deviceAlbumName(username)}`
}

/** Build a verified Android device file path under `/sdcard/DCIM/LivouUpload/<jobId>/<album>/`. */
export function deviceMediaFilePath(jobId: string, fileName: string, username?: string): string {
  if (!DEVICE_FILE_NAME_PATTERN.test(fileName)) {
    throw new Error('Invalid device media file name')
  }
  return `${deviceAlbumDirectory(jobId, username)}/${fileName}`
}

export const mobileUploadMediaItemSchema = z.strictObject({
  index: z.number().int().min(0).max(MAX_MEDIA_ITEMS_PER_JOB - 1),
  objectKey: z.string().min(1).max(1024),
  fileName: z.string().regex(DEVICE_FILE_NAME_PATTERN),
  kind: z.enum(['photo', 'video']),
  downloadPath: z.string().min(1).max(2048),
})

export const mobileUploadManifestSchema = z.strictObject({
  queueId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  stageId: z.string().min(1).max(100),
  deviceId: z.string().min(1).max(100),
  deviceSerial: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/),
  items: z.array(mobileUploadMediaItemSchema).min(1).max(MAX_MEDIA_ITEMS_PER_JOB),
})

export type MobileUploadMediaItem = z.infer<typeof mobileUploadMediaItemSchema>
export type MobileUploadMediaManifest = z.infer<typeof mobileUploadManifestSchema>
