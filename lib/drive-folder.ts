import { canonicalDriveFileUrl } from './creator-space-types'

export interface DriveFolderFile { id: string; name: string; mimeType: string; size?: string; md5Checksum?: string; modifiedTime?: string }
export const MAX_DRIVE_CAROUSEL_MEDIA = 20
const SUPPORTED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime'])

export function driveFolderId(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null
  try {
    const normalized = /^drive\.google\.com\//i.test(value.trim()) ? `https://${value.trim()}` : value.trim()
    const url = new URL(normalized)
    if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com' || url.port || url.username || url.password) return null
    return /^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{8,200})\/?$/.exec(url.pathname)?.[1] ?? null
  } catch { return null }
}

export function canonicalDriveSourceUrl(value: unknown): string {
  const id = driveFolderId(value)
  return id ? `https://drive.google.com/drive/folders/${id}` : canonicalDriveFileUrl(value)
}

/** Ignore non-media, but never silently omit an unsupported photo/video slide. */
export function orderDriveFolderMedia(files: DriveFolderFile[]): DriveFolderFile[] {
  const media = files.filter(file => /^(image|video)\//.test(file.mimeType))
  if (media.length < 2) throw new Error('Folder carousel harus berisi minimal 2 file foto/video.')
  if (media.length > MAX_DRIVE_CAROUSEL_MEDIA) throw new Error(`Folder carousel maksimal ${MAX_DRIVE_CAROUSEL_MEDIA} media.`)
  const numbered = new Map<number, DriveFolderFile>()
  for (const file of media) {
    if (!SUPPORTED_MIME.has(file.mimeType)) throw new Error(`Format media tidak didukung: ${file.name}. Gunakan JPG, PNG, WebP, MP4, atau MOV.`)
    const match = /^(\d{2})-/.exec(file.name)
    const number = match ? Number(match[1]) : 0
    if (!number) throw new Error(`Penamaan tidak valid: ${file.name}. Gunakan awalan 01-, 02-, 03-, dan seterusnya.`)
    if (numbered.has(number)) throw new Error(`Nomor ${String(number).padStart(2, '0')} duplikat. Setiap media harus memiliki nomor berbeda.`)
    numbered.set(number, file)
  }
  return Array.from({ length: media.length }, (_, index) => {
    const file = numbered.get(index + 1)
    if (!file) throw new Error(`Nomor ${String(index + 1).padStart(2, '0')} tidak ditemukan. Urutan harus dimulai dari 01- tanpa celah.`)
    return file
  })
}
