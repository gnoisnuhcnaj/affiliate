import fs from 'node:fs'
import path from 'node:path'
import { nanoid } from 'nanoid'

export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024 // 10MB

const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export function getPhotoDir(): string {
  return process.env.PHOTO_DIR ?? path.join(process.cwd(), 'photos')
}

/** Returns an Indonesian error message, or null when the photo is valid. */
export function validatePhoto(contentType: string, sizeBytes: number): string | null {
  if (!(ALLOWED_PHOTO_TYPES as readonly string[]).includes(contentType)) {
    return 'Format foto harus JPG, PNG, atau WebP'
  }
  if (sizeBytes > MAX_PHOTO_BYTES) {
    return 'Ukuran foto maksimal 10MB'
  }
  return null
}

/** Reject anything that is not a plain filename (path traversal protection). */
export function safePhotoFilename(filename: string): boolean {
  return filename.length > 0 && !filename.includes('/') && !filename.includes('\\') && filename !== '..' && filename !== '.'
}

/** Save photo bytes to disk and return the generated filename. */
export function savePhoto(buffer: Uint8Array, contentType: string, dir: string = getPhotoDir()): string {
  const ext = EXT_BY_TYPE[contentType] ?? 'bin'
  const filename = `${nanoid()}.${ext}`
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, filename), buffer)
  return filename
}

export function photoAbsPath(filename: string, dir: string = getPhotoDir()): string {
  return path.join(dir, filename)
}

export function deletePhotoFile(filename: string, dir: string = getPhotoDir()): void {
  const target = photoAbsPath(filename, dir)
  if (fs.existsSync(target)) fs.unlinkSync(target)
}
