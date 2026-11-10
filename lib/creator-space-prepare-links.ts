import 'server-only'
import type { DbConnection } from '@/db'
import type { CreatorSpaceMediaSnapshot } from './creator-space-types'
import { reserveCreatorDriveChecks } from './creator-drive-limits'
import { parseCreatorSpaceMediaLinks } from './creator-space-media-links'
import { hasDuplicateDriveFile, DuplicateDriveFileError } from './creator-space-submissions'
import { validateDriveSubmission, DriveMediaValidationError } from './drive-media-import'

/** Submission saves ordered Drive sources only. Full transfer belongs to Add to Library. */
export async function prepareDriveLinksSnapshot(db: DbConnection, ownerId: string, links: unknown, format: unknown, signal?: AbortSignal, excludingSubmissionId?: string): Promise<CreatorSpaceMediaSnapshot> {
  const parsed = parseCreatorSpaceMediaLinks(format, links)
  const sourceUrl = parsed.links[0]
  const sourceIds = parsed.links.map(url => /\/d\/([^/]+)/.exec(url)![1])
  if (await hasDuplicateDriveFile(db, sourceUrl, excludingSubmissionId, sourceIds)) throw new DuplicateDriveFileError()
  if (!await reserveCreatorDriveChecks(db, ownerId, parsed.links.length)) throw new DriveMediaValidationError('invalid', 'Terlalu banyak pemeriksaan link. Coba lagi dalam satu menit.')
  const media: CreatorSpaceMediaSnapshot['media'] = []
  for (const [index, url] of parsed.links.entries()) {
    let detected: Awaited<ReturnType<typeof validateDriveSubmission>>
    try { detected = await validateDriveSubmission(url, signal) }
    catch (error) {
      if (error instanceof DriveMediaValidationError) throw new DriveMediaValidationError(error.reason, `Slide ${index + 1}: ${error.message}`)
      throw new DriveMediaValidationError('invalid', `Slide ${index + 1}: file belum dapat diverifikasi.`)
    }
    if ((parsed.format === 'single_photo' && detected.kind !== 'photo') || (parsed.format === 'reel' && detected.kind !== 'video')) throw new DriveMediaValidationError('invalid', `Slide ${index + 1}: format media tidak sesuai pilihan ${parsed.format === 'reel' ? 'Reel' : 'Single Photo'}.`)
    if (!detected.size) throw new DriveMediaValidationError('invalid', `Slide ${index + 1}: ukuran media belum dapat diverifikasi.`)
    const extension = detected.mime === 'image/jpeg' ? 'jpg' : detected.mime === 'image/png' ? 'png' : detected.mime === 'image/webp' ? 'webp' : 'mp4'
    media.push({ sourceFileId: sourceIds[index], name: `Slide ${index + 1}`, key: '', kind: detected.kind, mime: detected.mime, extension, size: detected.size })
  }
  return { format: 'creator-space-links-v1', sourceUrl, media }
}
