import 'server-only'
import { DriveMediaValidationError } from './drive-media-import'
import { driveFolderId, orderDriveFolderMedia, type DriveFolderFile } from './drive-folder'

const MAX_LIST_BYTES = 1_048_576
const MAX_LIST_PAGES = 10
function parseFile(value: unknown): DriveFolderFile {
  if (!value || typeof value !== 'object') throw new Error('Invalid file')
  const row = value as Record<string, unknown>
  if (typeof row.id !== 'string' || !/^[A-Za-z0-9_-]{8,200}$/.test(row.id) || typeof row.name !== 'string' || typeof row.mimeType !== 'string') throw new Error('Invalid file')
  return { id: row.id, name: row.name, mimeType: row.mimeType,
    ...(typeof row.size === 'string' ? { size: row.size } : {}),
    ...(typeof row.md5Checksum === 'string' ? { md5Checksum: row.md5Checksum } : {}),
    ...(typeof row.modifiedTime === 'string' ? { modifiedTime: row.modifiedTime } : {}),
  }
}

/** Official public-data API; the API key never reaches browser code or response errors. */
export async function listDriveFolder(source: string, requestSignal?: AbortSignal, network: typeof fetch = fetch): Promise<DriveFolderFile[]> {
  const folderId = driveFolderId(source)
  if (!folderId) throw new DriveMediaValidationError('invalid', 'Link folder Google Drive tidak valid.')
  const key = process.env.GOOGLE_DRIVE_API_KEY?.trim()
  if (!key) throw new DriveFolderConfigurationError()
  const signal = AbortSignal.any([AbortSignal.timeout(15_000), ...(requestSignal ? [requestSignal] : [])])
  const files: DriveFolderFile[] = []
  const seen = new Set<string>()
  let pageToken: string | undefined
  try {
    for (let page = 0; page < MAX_LIST_PAGES; page++) {
      signal.throwIfAborted()
      const url = new URL('https://www.googleapis.com/drive/v3/files')
      url.searchParams.set('q', `'${folderId}' in parents and trashed = false`)
      url.searchParams.set('fields', 'nextPageToken,incompleteSearch,files(id,name,mimeType,size,md5Checksum,modifiedTime)')
      url.searchParams.set('pageSize', '100')
      if (pageToken) url.searchParams.set('pageToken', pageToken)
      const response = await network(url, { headers: { 'X-Goog-Api-Key': key }, signal, redirect: 'error', cache: 'no-store' })
      if (!response.ok || !response.body) throw new Error('Drive inaccessible')
      const reader = response.body.getReader()
      let bytes = 0
      const chunks: Uint8Array[] = []
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          bytes += value.length
          if (bytes > MAX_LIST_BYTES) throw new Error('Drive listing too large')
          chunks.push(value)
        }
      } finally { await reader.cancel().catch(() => {}) }
      const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!data || typeof data !== 'object') throw new Error('Invalid listing')
      const result = data as Record<string, unknown>
      if (!Array.isArray(result.files) || result.incompleteSearch === true) throw new Error('Incomplete listing')
      for (const value of result.files) {
        const file = parseFile(value)
        if (seen.has(file.id)) throw new Error('Duplicate listing')
        seen.add(file.id)
        files.push(file)
      }
      if (result.nextPageToken === undefined) return orderDriveFolderMedia(files)
      if (typeof result.nextPageToken !== 'string' || !result.nextPageToken || result.nextPageToken === pageToken) throw new Error('Invalid pagination')
      pageToken = result.nextPageToken
    }
    throw new Error('Too many pages')
  } catch (error) {
    if (requestSignal?.aborted) throw new DriveMediaValidationError('aborted', 'Request dibatalkan.')
    if (signal.aborted) throw new DriveMediaValidationError('timeout', 'Pembacaan folder Google Drive melewati batas waktu; coba lagi.')
    if (error instanceof Error && /^(Folder carousel|Format media|Penamaan|Nomor)/.test(error.message)) throw new DriveMediaValidationError('invalid', error.message)
    throw new DriveMediaValidationError('invalid', 'Folder Drive belum dapat dibaca lengkap. Pastikan folder dan semua media dapat diakses publik, lalu coba lagi.')
  }
}

export class DriveFolderConfigurationError extends Error {
  constructor() { super('Pembacaan folder Google Drive belum dikonfigurasi di server.'); this.name = 'DriveFolderConfigurationError' }
}
