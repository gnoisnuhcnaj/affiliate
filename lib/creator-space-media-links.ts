import { canonicalDriveFileUrl } from './creator-space-types'

export type CreatorSpaceMediaFormat = 'single_photo' | 'reel' | 'carousel'
export function changedCreatorMediaLinks(links: string[], previous: string[]): boolean[] {
  return links.map((link, index) => {
    try { return canonicalDriveFileUrl(link) !== canonicalDriveFileUrl(previous[index]) }
    catch { return Boolean(link.trim()) && link !== previous[index] }
  })
}

export const CREATOR_SPACE_MEDIA_FORMATS = ['single_photo', 'reel', 'carousel'] as const
export function parseCreatorSpaceMediaLinks(format: unknown, links: unknown): { format: CreatorSpaceMediaFormat | 'auto'; links: string[] } {
  if (format !== 'auto' && !CREATOR_SPACE_MEDIA_FORMATS.some(value => value === format)) throw new Error('Pilih format Single Photo, Reel, atau Carousel.')
  if (!Array.isArray(links) || links.length > 20 || links.length < (format === 'carousel' ? 2 : 1) || (format !== 'carousel' && format !== 'auto' && links.length !== 1)) throw new Error(format === 'carousel' ? 'Carousel wajib memiliki 2–20 slide.' : 'Single Photo dan Reel wajib memiliki tepat satu link.')
  const seen = new Set<string>()
  const canonical = links.map((value: unknown, index: number) => {
    let url: string
    try { url = canonicalDriveFileUrl(value) } catch { throw new Error(`Slide ${index + 1}: isi link langsung ke file Google Drive publik, bukan folder.`) }
    if (seen.has(url)) throw new Error(`Slide ${index + 1}: file yang sama tidak boleh digunakan dua kali.`)
    seen.add(url)
    return url
  })
  return { format: format as CreatorSpaceMediaFormat | 'auto', links: canonical }
}
