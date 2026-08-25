/**
 * Pure helpers for reel (video) uploads — no DB, no SDK. Big videos bypass the
 * server body limit via presigned multipart PUTs straight to the bucket.
 */

export const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'] as const

const EXT_BY_TYPE: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
}

/** Practical ceiling agreed in ticket 04 (~500MB). */
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024

/** Multipart part size — S3 requires ≥5MB for every part except the last. */
export const PART_SIZE_BYTES = 8 * 1024 * 1024

/** File extension for a video content type (bin fallback). */
export function videoExtensionFor(contentType: string): string {
  return EXT_BY_TYPE[contentType] ?? 'bin'
}

/** Returns an Indonesian error message, or null when the declared video is valid. */
export function validateVideoDeclaration(contentType: string, sizeBytes: number): string | null {
  if (!(ALLOWED_VIDEO_TYPES as readonly string[]).includes(contentType)) {
    return 'Format video harus MP4, WebM, atau MOV'
  }
  if (sizeBytes <= 0) return 'File video kosong'
  if (sizeBytes > MAX_VIDEO_BYTES) return 'Ukuran video maksimal 500MB'
  return null
}

export interface PartRange {
  /** 1-based, per S3 multipart convention. */
  partNumber: number
  start: number
  /** Exclusive end — slice bounds for File.slice(start, end). */
  end: number
}

/** Slice plan the client uses to cut the file into uploadable parts. */
export function planParts(sizeBytes: number, partSize: number = PART_SIZE_BYTES): PartRange[] {
  const parts: PartRange[] = []
  for (let start = 0; start < sizeBytes; start += partSize) {
    parts.push({ partNumber: parts.length + 1, start, end: Math.min(start + partSize, sizeBytes) })
  }
  return parts
}

/** Storage key guard for completed video objects (nanoid.ext, no path tricks). */
export function safeVideoKey(key: string): boolean {
  return (
    key.length > 0 &&
    !key.includes('/') &&
    !key.includes('\\') &&
    key !== '..' &&
    key !== '.' &&
    /\.(mp4|webm|mov)$/.test(key)
  )
}
