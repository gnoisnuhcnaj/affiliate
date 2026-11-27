import 'server-only'
import { request } from 'node:https'
import { lookup } from 'node:dns'
import type { LookupAddress } from 'node:dns'
import { isIP } from 'node:net'
import type { IncomingMessage } from 'node:http'
import { createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { canonicalDriveFileUrl } from './creator-space-types'
import { MAX_PHOTO_BYTES } from './photos'
import { MAX_VIDEO_BYTES } from './video-upload'
import { withDriveProbeSlot } from './creator-drive-limits'
import { inspectImportedVideo } from './video-inspection'

const HOSTS = new Set(['drive.google.com', 'drive.usercontent.google.com'])
const VALIDATION_PREFIX_BYTES = 64
const VALIDATION_TIMEOUT_MS = 15_000
const VALIDATION_ERROR = 'File Drive belum dapat diverifikasi. Periksa link dan akses publik, lalu coba lagi.'
export function validateDriveDownloadUrl(value: string): URL {
  const url = new URL(value)
  if (url.protocol !== 'https:' || !HOSTS.has(url.hostname) || url.port || url.username || url.password) throw new Error('Redirect download tidak diizinkan')
  return url
}
export function isPublicDownloadAddress(address: string): boolean {
  if (isIP(address) !== 4) return false // IPv4-only pinned lookup; IPv6 is not needed for this downloader.
  const [a, b, c] = address.split('.').map(Number)
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113))
}
export function mediaTypeFromHeader(bytes: Uint8Array): { mime: string; extension: string; kind: 'photo' | 'video' } | null {
  const b = Buffer.from(bytes)
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', extension: 'jpg', kind: 'photo' }
  if (b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return { mime: 'image/png', extension: 'png', kind: 'photo' }
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return { mime: 'image/webp', extension: 'webp', kind: 'photo' }
  if (b.subarray(4, 8).toString() === 'ftyp' && ['isom','iso2','mp41','mp42','avc1','M4V ','qt  '].includes(b.subarray(8, 12).toString())) return { mime: 'video/mp4', extension: 'mp4', kind: 'video' }
  return null
}

export interface DriveValidationNetwork {
  request?: typeof request
  lookup?: (hostname: string, options: { family: 4; all: true }, callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void
  timeoutMs?: number
}

function requestDriveResponse(url: URL, signal: AbortSignal, headers?: Record<string, string>, network: DriveValidationNetwork = {}): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = (network.request ?? request)(url, {
      method: 'GET',
      signal,
      headers,
      lookup: (hostname, options, callback) => {
        (network.lookup ?? lookup)(hostname, { ...options, family: 4, all: true }, (error, addresses) => {
          if (error || !addresses.length || addresses.some((entry) => !isPublicDownloadAddress(entry.address))) {
            callback(error ?? new Error('Alamat download ditolak'), '', 4)
            return
          }
          // Connect to the address actually validated, rather than resolving again.
          if (options.all) callback(null, addresses)
          else callback(null, addresses[0].address, 4)
        })
      },
    }, resolve)
    req.on('error', reject)
    req.end()
  })
}

async function openDriveResponse(source: string, signal: AbortSignal, headers?: Record<string, string>, network: DriveValidationNetwork = {}): Promise<IncomingMessage> {
  let url = source
  for (let hop = 0; hop < 4; hop++) {
    const parsed = validateDriveDownloadUrl(url)
    const response = await requestDriveResponse(parsed, signal, headers, network)
    if ([301, 302, 303, 307, 308].includes(response.statusCode ?? 0)) {
      const location = response.headers.location
      response.destroy()
      if (!location) throw new Error('Redirect tidak lengkap')
      url = new URL(location, parsed).href
      continue
    }
    return response
  }
  throw new Error('Terlalu banyak redirect Drive')
}

export class DriveMediaValidationError extends Error {
  constructor(readonly reason: 'invalid' | 'timeout' | 'aborted', message: string) {
    super(message)
    this.name = 'DriveMediaValidationError'
  }
}

/**
 * Checks anonymous Drive access and a bounded media signature only. The probe
 * reads at most 64 bytes and never downloads or stores the full source file.
 */
export async function validatePublicDriveMedia(source: string, requestSignal?: AbortSignal, network: DriveValidationNetwork = {}): Promise<{ kind: 'photo' | 'video'; mime: string; size?: number }> {
  let canonical: string
  try {
    canonical = canonicalDriveFileUrl(source)
  } catch (error) {
    throw new DriveMediaValidationError('invalid', error instanceof Error ? error.message : VALIDATION_ERROR)
  }
  if (requestSignal?.aborted) throw new DriveMediaValidationError('aborted', 'Request dibatalkan.')

  const id = /\/d\/([^/]+)/.exec(canonical)?.[1]
  if (!id) throw new DriveMediaValidationError('invalid', VALIDATION_ERROR)
  const controller = new AbortController()
  let timedOut = false
  const abortFromRequest = () => controller.abort(requestSignal?.reason)
  requestSignal?.addEventListener('abort', abortFromRequest, { once: true })
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, network.timeoutMs ?? VALIDATION_TIMEOUT_MS)
  let response: IncomingMessage | undefined
  try {
    // Confirm Drive's large-file scan warning without relaxing media validation.
    const url = `https://drive.usercontent.google.com/download?export=download&id=${encodeURIComponent(id)}&confirm=t`
    response = await openDriveResponse(url, controller.signal, { Range: `bytes=0-${VALIDATION_PREFIX_BYTES - 1}`, 'Accept-Encoding': 'identity' }, network)
    if (response.statusCode !== 200 && response.statusCode !== 206) throw new Error(VALIDATION_ERROR)
    const contentType = String(response.headers['content-type'] ?? '').split(';')[0].toLowerCase()
    const contentEncoding = String(response.headers['content-encoding'] ?? '').toLowerCase()
    if (contentType.includes('html') || contentType.includes('json') || (contentEncoding && contentEncoding !== 'identity')) throw new Error(VALIDATION_ERROR)

    let size: number
    let expectedProbeBytes: number
    if (response.statusCode === 206) {
      const contentRange = /^bytes 0-(\d+)\/(\d+)$/.exec(String(response.headers['content-range'] ?? ''))
      if (!contentRange) throw new Error(VALIDATION_ERROR)
      const end = Number(contentRange[1])
      size = Number(contentRange[2])
      expectedProbeBytes = end + 1
      if (!Number.isSafeInteger(end) || end >= VALIDATION_PREFIX_BYTES || !Number.isSafeInteger(size) || size <= end) throw new Error(VALIDATION_ERROR)
      if (response.headers['content-length'] !== undefined && Number(response.headers['content-length']) !== expectedProbeBytes) throw new Error(VALIDATION_ERROR)
    } else {
      if (response.headers['content-length'] === undefined) throw new Error(VALIDATION_ERROR)
      const declared = String(response.headers['content-length'])
      if (!/^\d+$/.test(declared)) throw new Error(VALIDATION_ERROR)
      size = Number(declared)
      if (!Number.isSafeInteger(size) || size <= 0) throw new Error(VALIDATION_ERROR)
      expectedProbeBytes = Math.min(size, VALIDATION_PREFIX_BYTES)
    }
    if (size !== undefined && size > MAX_VIDEO_BYTES) throw new Error(VALIDATION_ERROR)

    let header = Buffer.alloc(0)
    for await (const chunk of response) {
      if (controller.signal.aborted) throw new Error('Probe aborted')
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      const remaining = VALIDATION_PREFIX_BYTES - header.length
      if (remaining > 0) header = Buffer.concat([header, bytes.subarray(0, remaining)])
      if (header.length >= VALIDATION_PREFIX_BYTES) break
    }
    const media = mediaTypeFromHeader(header)
    if (!media || header.length < expectedProbeBytes || size > (media.kind === 'photo' ? MAX_PHOTO_BYTES : MAX_VIDEO_BYTES)) throw new Error(VALIDATION_ERROR)
    return { kind: media.kind, mime: media.mime, size }
  } catch (error) {
    if (requestSignal?.aborted) throw new DriveMediaValidationError('aborted', 'Request dibatalkan.')
    if (timedOut) throw new DriveMediaValidationError('timeout', 'Validasi Google Drive melewati batas waktu; coba lagi.')
    if (error instanceof DriveMediaValidationError) throw error
    throw new DriveMediaValidationError('invalid', VALIDATION_ERROR)
  } finally {
    clearTimeout(timer)
    requestSignal?.removeEventListener('abort', abortFromRequest)
    response?.destroy()
  }
}

/** Route-facing Drive probe. Rejects request cancellation after the probe before callers persist. */
export async function validateDriveSubmission(source: string, requestSignal?: AbortSignal): Promise<{ kind: 'photo' | 'video'; mime: string; size?: number }> {
  const media = await withDriveProbeSlot(() => validatePublicDriveMedia(source, requestSignal))
  if (requestSignal?.aborted) throw new DriveMediaValidationError('aborted', 'Request dibatalkan.')
  return media
}

export async function downloadDriveMedia(source: string, onProgress?: (bytes: { loadedBytes: number; totalBytes?: number }) => Promise<void>, network: DriveValidationNetwork = {}, requestSignal?: AbortSignal) {
  const canonical = canonicalDriveFileUrl(source)
  const id = /\/d\/([^/]+)/.exec(canonical)![1]
  const controller = new AbortController()
  if (requestSignal?.aborted) throw new DriveMediaValidationError('aborted', 'Request dibatalkan.')
  const abortFromRequest = () => controller.abort(requestSignal?.reason)
  requestSignal?.addEventListener('abort', abortFromRequest, { once: true })
  const timer = setTimeout(() => controller.abort(), 120_000)
  const directory = await mkdtemp(path.join(tmpdir(), 'affiliate-drive-'))
  const filename = path.join(directory, 'media')
  try {
    // Confirm Drive's large-file scan warning without relaxing media validation.
    const url = `https://drive.usercontent.google.com/download?export=download&id=${encodeURIComponent(id)}&confirm=t`
    const response = await openDriveResponse(url, controller.signal, undefined, network)
    if (response.statusCode !== 200) { response.destroy(); throw new Error('File Drive tidak tersedia; periksa akses publik/quota') }
    const contentType = String(response.headers['content-type'] ?? '').split(';')[0]
    if (contentType.includes('html') || contentType.includes('json')) { response.destroy(); throw new Error('Drive meminta login/konfirmasi atau membatasi download') }
    const declared = Number(response.headers['content-length'])
    const totalBytes = !response.headers['content-encoding'] && Number.isSafeInteger(declared) && declared > 0 ? declared : undefined
    let size = 0, header = Buffer.alloc(0)
    let media: ReturnType<typeof mediaTypeFromHeader> = null
    const guard = new Transform({ transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length
      header = Buffer.concat([header, chunk.subarray(0, Math.max(0, 64 - header.length))])
      media ??= mediaTypeFromHeader(header)
      if ((!media && header.length >= 64) || size > (media?.kind === 'photo' ? MAX_PHOTO_BYTES : MAX_VIDEO_BYTES)) { callback(new Error('Media tidak didukung atau melebihi batas ukuran')); return }
      if (onProgress) void onProgress({ loadedBytes: size, totalBytes: totalBytes && size <= totalBytes ? totalBytes : undefined }).catch(() => {}).then(() => callback(null, chunk))
      else callback(null, chunk)
    } })
    await pipeline(response, guard, createWriteStream(filename), { signal: controller.signal })
    if (onProgress) await onProgress({ loadedBytes: size, totalBytes: totalBytes === size ? totalBytes : undefined }).catch(() => {})
    const detected = mediaTypeFromHeader(header)
    if (!detected || size === 0) throw new Error('Isi file bukan media yang didukung')
    if (detected.kind === 'video') await inspectImportedVideo(filename)
    return { filename, size, ...detected, cleanup: () => rm(directory, { recursive: true, force: true }) }
  } catch (error) { await rm(directory, { recursive: true, force: true }); throw error }
  finally { clearTimeout(timer); requestSignal?.removeEventListener('abort', abortFromRequest) }
}
