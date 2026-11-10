import 'server-only'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { nanoid } from 'nanoid'
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { stagedMediaUploads } from '@/db/schema'
import type { CreatorSpaceMediaSnapshot } from './creator-space-types'
import { canonicalDriveSourceUrl } from './drive-folder'
import { hasDuplicateDriveFile, DuplicateDriveFileError } from './creator-space-submissions'
import { listDriveFolder } from './drive-folder-list'
import { downloadDriveMedia, DriveMediaValidationError } from './drive-media-import'
import { stagedObjectKey } from './media-object-key'
import { mediaObjectIdentity, objectStorageConfigured, uploadImportedMedia } from './r2'

export class CreatorSpaceSnapshotUnavailableError extends Error {
  constructor(message = 'Snapshot media belum dapat disimpan. Coba lagi setelah konfigurasi storage diperiksa.') { super(message); this.name = 'CreatorSpaceSnapshotUnavailableError' }
}

/** Server-owned receipt before each remote write; ambiguous uploads are never deleted. */
export async function prepareDriveFolderSnapshot(db: DbConnection, ownerId: string, sourceUrl: string, signal?: AbortSignal, excludingSubmissionId?: string): Promise<CreatorSpaceMediaSnapshot> {
  if (!objectStorageConfigured()) throw new CreatorSpaceSnapshotUnavailableError()
  const canonicalSource = canonicalDriveSourceUrl(sourceUrl)
  const operationId = nanoid()
  const receiptKey = stagedObjectKey(operationId, 'receipt', 'jpg')
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`creator-snapshot:${ownerId}:${canonicalSource}`}))`)
    const [active] = await tx.select({ key: stagedMediaUploads.key }).from(stagedMediaUploads).where(and(
      eq(stagedMediaUploads.ownerId, `creator:${ownerId}`), inArray(stagedMediaUploads.status, ['preparing', 'uploading', 'unknown']),
      sql`${stagedMediaUploads.metadata}->>'sourceUrl' = ${canonicalSource}`,
    )).limit(1)
    if (active) throw new CreatorSpaceSnapshotUnavailableError('Snapshot folder sebelumnya masih berjalan atau belum pasti. Hubungi admin untuk pemeriksaan sebelum mengirim ulang.')
    // This is a DB-only operation receipt, not a media object or a remote PUT.
    await tx.insert(stagedMediaUploads).values({ key: receiptKey, ownerId: `creator:${ownerId}`, status: 'preparing', metadata: { purpose: 'creator-space-snapshot-operation', sourceUrl: canonicalSource } })
  })
  try {
    const snapshot = await copyDriveFolderSnapshot(db, ownerId, sourceUrl, operationId, signal, excludingSubmissionId)
    await db.update(stagedMediaUploads).set({ status: 'completed', updatedAt: new Date().toISOString() }).where(eq(stagedMediaUploads.key, receiptKey))
    return snapshot
  } catch (error) {
    // Unknown individual PUT receipts still block retries; a crashed writer stays preparing.
    await db.update(stagedMediaUploads).set({ status: 'failed', updatedAt: new Date().toISOString() }).where(eq(stagedMediaUploads.key, receiptKey)).catch(() => {})
    throw error
  }
}

async function copyDriveFolderSnapshot(db: DbConnection, ownerId: string, sourceUrl: string, operationId: string, signal?: AbortSignal, excludingSubmissionId?: string): Promise<CreatorSpaceMediaSnapshot> {
  if (!objectStorageConfigured()) throw new CreatorSpaceSnapshotUnavailableError()
  const canonicalSource = canonicalDriveSourceUrl(sourceUrl)
  const files = await listDriveFolder(sourceUrl, signal)
  if (await hasDuplicateDriveFile(db, canonicalSource, excludingSubmissionId, files.map(file => file.id))) throw new DuplicateDriveFileError()
  const media: CreatorSpaceMediaSnapshot['media'] = []
  for (const file of files) {
    if (signal?.aborted) throw new DriveMediaValidationError('aborted', 'Request dibatalkan.')
    let downloaded: Awaited<ReturnType<typeof downloadDriveMedia>>
    try { downloaded = await downloadDriveMedia(`https://drive.google.com/file/d/${file.id}/view`, undefined, {}, signal) }
    catch {
      if (signal?.aborted) throw new DriveMediaValidationError('aborted', 'Request dibatalkan.')
      throw new DriveMediaValidationError('invalid', `Media ${file.name} belum dapat diunduh lengkap. Periksa akses publik dan batas ukuran.`)
    }
    try {
      if (signal?.aborted) throw new DriveMediaValidationError('aborted', 'Request dibatalkan.')
      if ((file.mimeType.startsWith('image/') && downloaded.kind !== 'photo') || (file.mimeType.startsWith('video/') && downloaded.kind !== 'video')) throw new DriveMediaValidationError('invalid', `Jenis media ${file.name} tidak sesuai dengan isi file.`)
      if (file.size !== undefined && Number(file.size) !== downloaded.size) throw new DriveMediaValidationError('invalid', `File ${file.name} berubah saat dibaca. Baca ulang folder.`)
      if (file.md5Checksum) {
        const hash = createHash('md5')
        for await (const chunk of createReadStream(downloaded.filename)) hash.update(chunk)
        if (hash.digest('hex') !== file.md5Checksum.toLowerCase()) throw new DriveMediaValidationError('invalid', `File ${file.name} berubah saat dibaca. Baca ulang folder.`)
      }
      const item = { sourceFileId: file.id, name: file.name, key: stagedObjectKey(operationId, nanoid(), downloaded.extension), kind: downloaded.kind, mime: downloaded.mime, extension: downloaded.extension, size: downloaded.size }
      await db.insert(stagedMediaUploads).values({ key: item.key, ownerId: `creator:${ownerId}`, status: 'uploading', metadata: { purpose: 'creator-space-snapshot', sourceUrl: canonicalSource, ...item } })
      try {
        await uploadImportedMedia(item.key, downloaded.filename, item.mime, item.size)
        const stored = await mediaObjectIdentity(item.key)
        if (!stored || stored.size !== item.size || stored.contentType !== item.mime) throw new Error('Snapshot identity unavailable')
        await db.update(stagedMediaUploads).set({ status: 'ready', updatedAt: new Date().toISOString() }).where(and(eq(stagedMediaUploads.key, item.key), eq(stagedMediaUploads.status, 'uploading')))
      } catch {
        await db.update(stagedMediaUploads).set({ status: 'unknown', updatedAt: new Date().toISOString() }).where(eq(stagedMediaUploads.key, item.key)).catch(() => {})
        throw new CreatorSpaceSnapshotUnavailableError('Hasil penyimpanan snapshot belum pasti. Jangan kirim ulang secara buta; hubungi admin untuk pemeriksaan.')
      }
      media.push(item)
    } finally { await Promise.resolve(downloaded.cleanup()).catch(() => {}) }
  }
  if (signal?.aborted) throw new DriveMediaValidationError('aborted', 'Request dibatalkan.')
  // Reject folder edits during a long upload rather than accepting a mixed source version.
  const current = await listDriveFolder(sourceUrl, signal)
  if (JSON.stringify(current) !== JSON.stringify(files)) throw new DriveMediaValidationError('invalid', 'Isi folder berubah saat disalin. Periksa folder dan kirim ulang.')
  return { format: 'creator-space-media-v1', sourceUrl: canonicalDriveSourceUrl(sourceUrl), media }
}
