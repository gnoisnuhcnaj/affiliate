import { afterEach, describe, expect, it, vi } from 'vitest'
import { presignVideoParts } from '@/lib/r2'
import {
  MAX_VIDEO_BYTES,
  PART_SIZE_BYTES,
  planParts,
  safeVideoKey,
  validateVideoDeclaration,
} from '@/lib/video-upload'

describe('video upload helpers (ticket 04)', () => {
  it('validates declared video type and size', () => {
    expect(validateVideoDeclaration('video/x-matroska', 100)).toBe('Format video harus MP4, WebM, atau MOV')
    expect(validateVideoDeclaration('video/mp4', 0)).toBe('File video kosong')
    expect(validateVideoDeclaration('video/mp4', MAX_VIDEO_BYTES + 1)).toBe('Ukuran video maksimal 500MB')
    expect(validateVideoDeclaration('video/quicktime', 1024)).toBeNull()
  })

  it('plans multipart slices covering the whole file exactly once', () => {
    // smaller than one part → single part
    expect(planParts(1024)).toEqual([{ partNumber: 1, start: 0, end: 1024 }])
    // exactly one part size
    expect(planParts(PART_SIZE_BYTES)).toEqual([{ partNumber: 1, start: 0, end: PART_SIZE_BYTES }])
    // 20MB with 8MB parts → 8 + 8 + 4
    const twenty = planParts(20 * 1024 * 1024)
    expect(twenty.map((p) => p.partNumber)).toEqual([1, 2, 3])
    expect(twenty[2]).toEqual({ partNumber: 3, start: 16 * 1024 * 1024, end: 20 * 1024 * 1024 })
    // adjacent, no gaps or overlaps
    for (let i = 1; i < twenty.length; i++) expect(twenty[i].start).toBe(twenty[i - 1].end)
    expect(planParts(0)).toEqual([])
  })

  it('guards storage keys for completed videos', () => {
    expect(safeVideoKey('abc123.mp4')).toBe(true)
    expect(safeVideoKey('abc.webm')).toBe(true)
    expect(safeVideoKey('../etc/passwd.mp4')).toBe(false)
    expect(safeVideoKey('a/b.mp4')).toBe(false)
    expect(safeVideoKey('abc.jpg')).toBe(false)
    expect(safeVideoKey('abc')).toBe(false)
  })

  it('composes presigned part PUT URLs against the configured bucket (offline SigV4)', async () => {
    // Dummy values — SigV4 signing is computed offline, no network, no real credentials.
    vi.stubEnv('S3_ENDPOINT', 'https://test-account.r2.cloudflarestorage.com')
    vi.stubEnv('S3_ACCESS_KEY_ID', 'test-key')
    vi.stubEnv('S3_SECRET_ACCESS_KEY', 'test-secret-value-dummy')
    vi.stubEnv('S3_BUCKET', 'affiliate-product')
    vi.stubEnv('S3_PUBLIC_URL', 'https://example.com/storage')

    const urls = await presignVideoParts('vid123.mp4', 'upload-9', [1, 2])
    expect(urls).toHaveLength(2)
    for (const url of urls) {
      const parsed = new URL(url)
      // SDK may pick virtual-hosted or path style — both must hit the R2 endpoint
      expect(parsed.hostname.endsWith('.r2.cloudflarestorage.com')).toBe(true)
      expect(parsed.pathname).toContain('vid123.mp4')
      expect(parsed.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256')
      expect(parsed.searchParams.get('uploadId')).toBe('upload-9')
      expect(parsed.searchParams.has('partNumber')).toBe(true)
      expect(parsed.searchParams.has('X-Amz-Signature')).toBe(true)
    }
    // each part number is distinct in its URL
    expect(urls[0]).not.toBe(urls[1])
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })
})
