import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET as photo } from '@/app/photos/[...key]/route'
import { GET as video } from '@/app/videos/[...key]/route'

const storage = vi.hoisted(() => ({ configured: vi.fn(), photo: vi.fn(), video: vi.fn() }))
vi.mock('@/lib/r2', () => ({
  objectStorageConfigured: storage.configured,
  getPhoto: storage.photo,
  getVideoStream: storage.video,
}))
// A local file would exist; the proxy must never consult it.
const disk = vi.hoisted(() => ({ existsSync: vi.fn(() => true), readFileSync: vi.fn(() => Buffer.from('local')) }))
vi.mock('node:fs', () => ({ default: disk }))

afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs() })
const params = (filename: string) => ({ params: Promise.resolve({ key: filename.split('/') }) })
const request = new Request('http://localhost/photos/example.jpg')

describe('object-storage-only media proxy', () => {
  it('serves object bytes in development even when a matching local file exists', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('S3_ENABLED', '')
    storage.configured.mockReturnValue(true)
    storage.photo.mockResolvedValue({ bytes: new Uint8Array([1, 2, 3]), contentType: 'image/jpeg' })
    const response = await photo(request, params('example.jpg'))
    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
    expect(response.headers.get('cache-control')).toContain('31536000')
    expect(disk.existsSync).not.toHaveBeenCalled()
    expect(disk.readFileSync).not.toHaveBeenCalled()
  })

  it('serves a nested key without dropping its prefix', async () => {
    storage.configured.mockReturnValue(true)
    storage.photo.mockResolvedValue({ bytes: new Uint8Array([1]), contentType: 'image/jpeg' })
    const key = 'contents/002-C/002-C_01_abc.jpg'
    expect((await photo(request, params(key))).status).toBe(200)
    expect(storage.photo).toHaveBeenCalledWith(key)
  })

  it('reports missing configuration instead of local fallback or a false 404', async () => {
    storage.configured.mockReturnValue(false)
    const response = await photo(request, params('example.jpg'))
    expect(response.status).toBe(503)
    expect(storage.photo).not.toHaveBeenCalled()
    expect(response.headers.get('cache-control') ?? '').not.toContain('immutable')
  })

  it('separates missing objects from provider failures', async () => {
    storage.configured.mockReturnValue(true)
    storage.photo.mockResolvedValue(null)
    expect((await photo(request, params('missing.jpg'))).status).toBe(404)
    storage.photo.mockRejectedValue(new Error('private provider detail'))
    const failure = await photo(request, params('example.jpg'))
    expect(failure.status).toBe(502)
    expect(await failure.text()).not.toContain('private provider detail')
  })

  it('rejects unsafe names before storage access', async () => {
    expect((await photo(request, params('../bad.jpg'))).status).toBe(400)
    expect(storage.photo).not.toHaveBeenCalled()
  })

  it('preserves Range streaming and success cache headers for video', async () => {
    storage.configured.mockReturnValue(true)
    storage.video.mockResolvedValue({
      body: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([1, 2])); controller.close() } }),
      contentType: 'video/mp4', contentLength: 2, contentRange: 'bytes 0-1/10',
    })
    const response = await video(new Request('http://localhost/videos/reel.mp4', { headers: { range: 'bytes=0-1' } }), params('reel.mp4'))
    expect(storage.video).toHaveBeenCalledWith('reel.mp4', 'bytes=0-1')
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 0-1/10')
    expect(response.headers.get('accept-ranges')).toBe('bytes')
  })
})
