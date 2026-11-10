import { describe, expect, it, vi } from 'vitest'
import { PassThrough } from 'node:stream'
import { access } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { canonicalDriveFileUrl } from '@/lib/creator-space-types'
import { validateDriveDownloadUrl, mediaTypeFromHeader, isPublicDownloadAddress, validatePublicDriveMedia, DriveMediaValidationError, type DriveValidationNetwork } from '@/lib/drive-media-import'

function driveResponse(statusCode: number, headers: Record<string, string>, bytes = Buffer.alloc(0)) {
  const response = new PassThrough() as PassThrough & { statusCode: number; headers: Record<string, string> }
  response.statusCode = statusCode
  response.headers = headers
  const expectedBytes = statusCode === 206 ? Number(/^bytes 0-(\d+)\//.exec(headers['content-range'] ?? '')?.[1]) + 1 : bytes.length
  const body = expectedBytes > bytes.length ? Buffer.concat([bytes, Buffer.alloc(expectedBytes - bytes.length)]) : bytes
  queueMicrotask(() => { if (body.length) response.write(body); response.end() })
  return response as unknown as IncomingMessage
}

function networkFor(responses: Array<IncomingMessage>, addresses: string[] = ['142.250.72.14']): DriveValidationNetwork {
  return {
    lookup: (_hostname, _options, callback) => callback(null, addresses.map((address) => ({ address, family: 4 }))),
    request: vi.fn((_url: URL, options: import('node:https').RequestOptions, onResponse?: (response: IncomingMessage) => void) => {
      let onError: ((error: Error) => void) | undefined
      const address = options.lookup as (hostname: string, options: { all?: boolean }, callback: (error: Error | null, address: string | Array<{ address: string; family: number }>, family?: number) => void) => void
      address('drive.google.com', { all: true }, (error) => {
        if (error) { queueMicrotask(() => onError?.(error)); return }
        queueMicrotask(() => onResponse?.(responses.shift()!))
      })
      options.signal?.addEventListener('abort', () => queueMicrotask(() => onError?.(new Error('aborted'))), { once: true })
      return { on: (event: string, listener: (error: Error) => void) => { if (event === 'error') onError = listener }, end: () => {} } as never
    }) as unknown as DriveValidationNetwork['request'],
  }
}

const pngHeader = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0])
const webpHeader = Buffer.from('RIFF1234WEBP', 'ascii')
const mp4Header = Buffer.from([0,0,0,24,102,116,121,112,105,115,111,109,0,0,0,0])
const driveFile = 'https://drive.google.com/file/d/FILE_ID_001/view'
const rangeHeaders = { 'content-type': 'application/octet-stream', 'content-range': 'bytes 0-63/1024' }
describe('bounded public Drive import', () => {
  it('rejects arbitrary hosts, credentials, private addresses and folder links', () => {
    expect(() => canonicalDriveFileUrl('https://drive.google.com/drive/folders/abc')).toThrow()
    expect(() => validateDriveDownloadUrl('http://drive.google.com/file')).toThrow()
    expect(() => validateDriveDownloadUrl('https://drive.google.com.evil.test/file')).toThrow()
    expect(() => validateDriveDownloadUrl('https://user:password@drive.google.com/file')).toThrow()
    expect(isPublicDownloadAddress('127.0.0.1')).toBe(false)
    expect(isPublicDownloadAddress('169.254.169.254')).toBe(false)
    expect(isPublicDownloadAddress('10.1.1.1')).toBe(false)
    for (const address of ['192.0.2.1', '198.51.100.1', '203.0.113.1', '192.88.99.1', '198.19.1.1', '::1', '::ffff:127.0.0.1']) expect(isPublicDownloadAddress(address)).toBe(false)
    expect(mediaTypeFromHeader(Buffer.from('<html>login</html>'))).toBeNull()
    expect(mediaTypeFromHeader(Buffer.from([0xff,0xd8,0xff,0xe0]))).toEqual({ mime: 'image/jpeg', extension: 'jpg', kind: 'photo' })
  })

  it('validates every supported photo/video signature using only a small range request', async () => {
    for (const [bytes, media] of [
      [Buffer.from([0xff,0xd8,0xff,0xe0]), { kind: 'photo', mime: 'image/jpeg' }],
      [pngHeader, { kind: 'photo', mime: 'image/png' }],
      [webpHeader, { kind: 'photo', mime: 'image/webp' }],
      [mp4Header, { kind: 'video', mime: 'video/mp4' }],
    ] as const) {
      const network = networkFor([driveResponse(206, rangeHeaders, bytes)])
      await expect(validatePublicDriveMedia(driveFile, undefined, network)).resolves.toMatchObject({ ...media, size: 1024 })
      expect(network.request).toHaveBeenCalledTimes(1)
    }
  })

  it('validates large QuickTime files through the confirmed download endpoint', async () => {
    const quickTimeHeader = Buffer.from([0,0,0,20,102,116,121,112,113,116,32,32,0,0,0,0])
    const network = networkFor([driveResponse(206, { ...rangeHeaders, 'content-range': 'bytes 0-63/123628131', 'content-length': '64' }, quickTimeHeader)])
    await expect(validatePublicDriveMedia(driveFile, undefined, network)).resolves.toEqual({ kind: 'video', mime: 'video/mp4', size: 123628131 })
    expect(network.request).toHaveBeenCalledWith(
      new URL('https://drive.usercontent.google.com/download?export=download&id=FILE_ID_001&confirm=t'),
      expect.objectContaining({ headers: { Range: 'bytes=0-63', 'Accept-Encoding': 'identity' } }),
      expect.any(Function),
    )
  })

  it('rejects unknown size when Drive ignores Range and omits Content-Length', async () => {
    const network = networkFor([driveResponse(200, { 'content-type': 'application/octet-stream' }, pngHeader)])
    await expect(validatePublicDriveMedia(driveFile, undefined, network)).rejects.toMatchObject({ reason: 'invalid' })
  })

  it('rejects redirect to a non-allowlisted host before making the second request', async () => {
    const network = networkFor([
      driveResponse(302, { location: 'http://127.0.0.1/admin' }),
      driveResponse(206, rangeHeaders, pngHeader),
    ])
    await expect(validatePublicDriveMedia(driveFile, undefined, network)).rejects.toMatchObject({ reason: 'invalid' })
    expect(network.request).toHaveBeenCalledTimes(1)
  })

  it('rejects DNS answers that include private IPv4 addresses', async () => {
    const network = networkFor([driveResponse(206, rangeHeaders, pngHeader)], ['142.250.72.14', '10.0.0.4'])
    await expect(validatePublicDriveMedia(driveFile, undefined, network)).rejects.toMatchObject({ reason: 'invalid' })
    expect(network.request).toHaveBeenCalledTimes(1)
  })

  it('rejects HTML, unsupported signatures, empty and over-limit declared media', async () => {
    await expect(validatePublicDriveMedia(driveFile, undefined, networkFor([driveResponse(200, { 'content-type': 'text/html', 'content-length': '50' }, Buffer.from('<html>'))]))).rejects.toMatchObject({ reason: 'invalid' })
    await expect(validatePublicDriveMedia(driveFile, undefined, networkFor([driveResponse(206, rangeHeaders, Buffer.alloc(64, 1))]))).rejects.toMatchObject({ reason: 'invalid' })
    await expect(validatePublicDriveMedia(driveFile, undefined, networkFor([driveResponse(206, { ...rangeHeaders, 'content-range': 'bytes 0-63/600000000' }, mp4Header)]))).rejects.toMatchObject({ reason: 'invalid' })
  })

  it('preserves full-download validation and removes temporary media when cleaned up', async () => {
    const { downloadDriveMedia } = await import('@/lib/drive-media-import')
    const network = networkFor([driveResponse(200, { 'content-type': 'application/octet-stream', 'content-length': String(pngHeader.length) }, pngHeader)])
    const media = await downloadDriveMedia(driveFile, undefined, network)
    expect(media).toMatchObject({ kind: 'photo', mime: 'image/png', size: pngHeader.length })
    expect(network.request).toHaveBeenCalledTimes(1)
    expect(network.request).toHaveBeenCalledWith(
      new URL('https://drive.usercontent.google.com/download?export=download&id=FILE_ID_001&confirm=t'),
      expect.any(Object),
      expect.any(Function),
    )
    await expect(access(media.filename)).resolves.toBeUndefined()
    await media.cleanup()
    await expect(access(media.filename)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('does not start a full download for an already cancelled submission request', async () => {
    const { downloadDriveMedia } = await import('@/lib/drive-media-import')
    const controller = new AbortController(); controller.abort()
    const network = networkFor([])
    await expect(downloadDriveMedia(driveFile, undefined, network, controller.signal)).rejects.toMatchObject({ reason: 'aborted' })
    expect(network.request).not.toHaveBeenCalled()
  })

  it('enforces timeout and request abort with typed errors', async () => {
    const slowNetwork: DriveValidationNetwork = {
      lookup: (_hostname, _options, callback) => callback(null, [{ address: '142.250.72.14', family: 4 }]),
      request: ((_url: URL, options: import('node:https').RequestOptions) => ({ on: (event: string, listener: (error: Error) => void) => {
        if (event === 'error') options.signal?.addEventListener('abort', () => listener(new Error('aborted')), { once: true })
      }, end: () => {} })) as unknown as DriveValidationNetwork['request'],
      timeoutMs: 5,
    }
    await expect(validatePublicDriveMedia(driveFile, undefined, slowNetwork)).rejects.toMatchObject({ reason: 'timeout' })
    const controller = new AbortController()
    controller.abort()
    await expect(validatePublicDriveMedia(driveFile, controller.signal, networkFor([]))).rejects.toMatchObject({ reason: 'aborted' })
    await expect(validatePublicDriveMedia(driveFile, controller.signal, networkFor([]))).rejects.toBeInstanceOf(DriveMediaValidationError)
  })
})
