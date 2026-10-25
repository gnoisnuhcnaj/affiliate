import 'server-only'
import { request } from 'node:https'
import { lookup } from 'node:dns'
import { isIP } from 'node:net'
import { createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { canonicalDriveFileUrl } from './creator-space-types'
import { MAX_PHOTO_BYTES } from './photos'
import { MAX_VIDEO_BYTES } from './video-upload'

const HOSTS = new Set(['drive.google.com', 'drive.usercontent.google.com'])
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
/** Anonymous public downloads only. Confirmation/login/abuse pages are rejected, never bypassed. */
export async function downloadDriveMedia(source: string, onProgress?: (bytes: { loadedBytes: number; totalBytes?: number }) => Promise<void>) {
  const canonical = canonicalDriveFileUrl(source)
  const id = /\/d\/([^/]+)/.exec(canonical)![1]
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 120_000)
  const directory = await mkdtemp(path.join(tmpdir(), 'affiliate-drive-'))
  const filename = path.join(directory, 'media')
  try {
    let url = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`
    for (let hop = 0; hop < 4; hop++) {
      const parsed = validateDriveDownloadUrl(url)
      const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
        const req = request(parsed, { method: 'GET', signal: controller.signal, lookup: (hostname, options, callback) => {
          lookup(hostname, { ...options, family: 4, all: true }, (error, addresses) => {
            if (error || !addresses.length || addresses.some((entry) => !isPublicDownloadAddress(entry.address))) { callback(error ?? new Error('Alamat download ditolak'), '', 4); return }
            // Connect to the address actually validated, rather than resolving again.
            if (options.all) callback(null, addresses)
            else callback(null, addresses[0].address, 4)
          })
        } }, resolve)
        req.on('error', reject); req.end()
      })
      if ([301,302,303,307,308].includes(response.statusCode ?? 0)) {
        const location = response.headers.location
        response.destroy()
        if (!location) throw new Error('Redirect tidak lengkap')
        url = new URL(location, parsed).href
        continue
      }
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
      return { filename, size, ...detected, cleanup: () => rm(directory, { recursive: true, force: true }) }
    }
    throw new Error('Terlalu banyak redirect Drive')
  } catch (error) { await rm(directory, { recursive: true, force: true }); throw error }
  finally { clearTimeout(timer) }
}
